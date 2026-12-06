use super::*;
use crate::models::plugin_host::time::MediaSeconds;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RestoreOptions {
    tracks: Vec<QueueTrack>,
    #[serde(default)]
    queue_sources: Vec<String>,
    current_source: Option<String>,
    current_time: MediaSeconds,
    playback_mode: String,
    seamless_playback: bool,
    crossfade_playback: bool,
    crossfade_duration_ms: u64,
    #[serde(default)]
    only_if_empty: bool,
}

pub(crate) struct PreparedRestore {
    backend: PlayerBackend,
    event: Option<PlaybackAdvancedEvent>,
    only_if_empty: bool,
}

// File metadata is prepared against a private queue. No live queue, session or
// audio state changes until the gateway rechecks the requesting instance.
pub(crate) fn prepare(app: &AppHandle, options: RestoreOptions) -> Result<PreparedRestore, String> {
    let mut backend = PlayerBackend::default();
    set_queue_backend(
        &mut backend,
        options.tracks,
        options.current_source.as_deref(),
        options.playback_mode,
        options.seamless_playback,
        options.crossfade_playback,
        options.crossfade_duration_ms,
    );
    restore_order(&mut backend.queue_sources, options.queue_sources);
    let restored = initial_queue_source(&mut backend, options.current_source.as_deref());
    let position = match (options.current_source.as_deref(), restored.as_ref()) {
        (Some(requested), Some((source, _)))
            if queue_source_key_for_source(&backend.queue_tracks, requested).as_ref() != Some(source) => 0.0,
        _ => options.current_time.into(),
    };
    backend.current_source = restored.as_ref().map(|(source, _)| source.clone());
    backend.queue_index = restored.as_ref().map(|(_, index)| *index);
    let state = Arc::new(Mutex::new(backend));
    let event = if let Some((source, index)) = restored {
        let online = is_plugin_queue_source(&source) || is_rust_playable_url(&source);
        let track = playback_advanced_track(&state, app, &source, Some(index), online, None)?;
        Some(PlaybackAdvancedEvent {
            source,
            track,
            position,
        })
    } else {
        None
    };
    let backend = Arc::try_unwrap(state)
        .map_err(|_| "Restore state is shared".to_string())?
        .into_inner()
        .map_err(|error| error.to_string())?;
    Ok(PreparedRestore { backend, event, only_if_empty: options.only_if_empty })
}

fn restore_order(sources: &mut Vec<String>, saved: Vec<String>) {
    use std::collections::HashSet;
    if saved.len() == sources.len()
        && saved.iter().collect::<HashSet<_>>() == sources.iter().collect::<HashSet<_>>()
    {
        *sources = saved;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restore_preserves_saved_shuffle_order_when_tracks_match() {
        let mut sources = vec!["A".into(), "B".into(), "C".into()];
        restore_order(&mut sources, vec!["B".into(), "A".into(), "C".into()]);
        assert_eq!(sources, ["B", "A", "C"]);
        restore_order(&mut sources, vec!["B".into(), "B".into(), "C".into()]);
        assert_eq!(sources, ["B", "A", "C"]);
    }
}

pub(crate) fn version(app: &AppHandle) -> Result<(u64, u64), String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|error| error.to_string())?;
    Ok((backend.playback_generation, backend.queue_revision))
}

fn current(backend: &PlayerBackend, version: (u64, u64)) -> bool {
    (backend.playback_generation, backend.queue_revision) == version
}

pub(crate) fn commit(
    app: &AppHandle,
    prepared: PreparedRestore,
    version: (u64, u64),
) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    let snapshot = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        if prepared.only_if_empty && (!backend.queue_tracks.is_empty() || backend.current_source.is_some()) {
            return Ok(queue_snapshot_from_backend(&backend));
        }
        if !current(&backend, version) {
            return Err("Playback request was replaced.".into());
        }
        restore_queue_backend(&mut backend, prepared.backend);
        backend.session_initialized = true;
        backend.session_source = prepared.event.as_ref().map(|event| event.source.clone());
        backend.session_position = prepared.event.as_ref().map_or(0.0, |event| event.position);
        queue_snapshot_from_backend(&backend)
    };
    if let Some(event) = prepared.event {
        publish_playback_advanced(app, &event);
    }
    let _ = crate::plugin_host::service_events::emit(&app,"queue", &snapshot);
    Ok(snapshot)
}


