use super::*;
use crate::models::plugin_host::time::MediaSeconds;
use super::queue_source::QueueOrigin;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RestoreOptions<T = QueueTrack> {
    pub(super) tracks: Vec<T>,
    #[serde(default)]
    pub(super) queue_sources: Vec<String>,
    pub(super) current_source: Option<String>,
    pub(super) current_time: MediaSeconds,
    pub(super) playback_mode: String,
    pub(super) seamless_playback: bool,
    pub(super) crossfade_playback: bool,
    pub(super) crossfade_duration_ms: u64,
    #[serde(default)]
    pub(super) only_if_empty: bool,
    #[serde(skip)]
    pub(super) queue_source: Option<QueueOrigin>,
}

pub(crate) struct PreparedRestore {
    backend: PlayerBackend,
    event: Option<PlaybackAdvancedEvent>,
    only_if_empty: bool,
}

impl PreparedRestore {
    pub(super) fn has_local_source(&self) -> bool {
        self.event.as_ref().is_some_and(|event| !event.source.contains("://"))
    }
}

pub(crate) fn load_pending_audio(app: &AppHandle) -> Result<(), String> {
    use crate::workers::protocol::{methods, WorkerMessage, WorkerRequest};
    let state = app.state::<PlayerState>();
    let (source, generation) = {
        let backend = state.inner.lock().map_err(|error| error.to_string())?;
        if backend.pending_audio_restore != Some(backend.playback_generation) {
            return Ok(());
        }
        let Some(source) = backend.current_source.clone() else { return Ok(()); };
        (source, backend.playback_generation)
    };
    let audio = app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>();
    let reader = super::files::open(app, &source)?;
    let mut worker = audio.lock_worker()?;
    let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
    if backend.pending_audio_restore != Some(generation) || backend.playback_generation != generation {
        return Ok(());
    }
    backend.pending_audio_restore = None;
    let file = audio.register_file_reader(reader)?;
    let token = file.token.clone();
    let request = WorkerRequest {
        id: uuid::Uuid::new_v4().to_string(),
        method: methods::PLAYER_PLAY_SESSION.into(),
        payload: json!({ "file": file, "sourceId": source, "pausedPosition": backend.session_position }),
    };
    let sent = worker.send_request(&request);
    drop(backend);
    let result = sent.and_then(|()| worker.receive_response(&request.id, |_| Ok(())));
    match result {
        Ok(WorkerMessage::Response { ok: true, .. }) => audio.retire_file_channels(true, 0),
        result => {
            audio.discard_file_channel(&token);
            match result {
                Ok(WorkerMessage::Response { error: Some(error), .. }) | Err(error) => Err(error),
                _ => Err("Unable to load restored audio".into()),
            }
        }
    }
}

// File metadata is prepared against a private queue. No live queue, session or
// audio state changes until the gateway rechecks the requesting instance.
pub(crate) fn prepare(app: &AppHandle, options: RestoreOptions) -> Result<PreparedRestore, String> {
    let tracks = queue_library::store_tracks(app, options.tracks.into_iter().filter_map(normalize_queue_track).collect())?;
    prepare_stored(app, RestoreOptions {
        tracks,
        queue_sources: options.queue_sources,
        current_source: options.current_source,
        current_time: options.current_time,
        playback_mode: options.playback_mode,
        seamless_playback: options.seamless_playback,
        crossfade_playback: options.crossfade_playback,
        crossfade_duration_ms: options.crossfade_duration_ms,
        only_if_empty: options.only_if_empty,
        queue_source: options.queue_source,
    })
}

pub(super) fn prepare_stored(app: &AppHandle, options: RestoreOptions<StoredQueueTrack>) -> Result<PreparedRestore, String> {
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
    backend.queue_source = options.queue_source;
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


