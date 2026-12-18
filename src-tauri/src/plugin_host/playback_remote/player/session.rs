use super::{queue::*, PlayerState};
use crate::{plugin_host::playback_remote::repository::playback_domain,plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlaybackSession {
    current_track: Option<QueueTrack>,
    queue_tracks: Vec<QueueTrack>,
    #[serde(default)]
    queue_sources: Vec<String>,
    current_time: f64,
    playback_mode: String,
}

fn write(app: &AppHandle, session: &PlaybackSession, control: &Control) -> Result<(), String> {
    let payload = serde_json::to_string(session).map_err(|error| error.to_string())?;
    playback_domain::save(&app.state::<Domains>(), payload, control).map(|_| ()).map_err(|error| error.to_string())
}

pub(crate) fn save(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|e| e.to_string())?;
    let Some(session) = snapshot(&backend) else {
        return Ok(());
    };
    write(app, &session, &Control::new(Deadline::after(std::time::Duration::from_secs(5))))
}

// Changing mode before queue restoration must preserve the saved tracks and position.
pub(crate) fn save_mode(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|e| e.to_string())?;
    if backend.session_initialized {
        drop(backend);
        return save(app);
    }
    let mode = queue_playback_options(&backend).0;
    let control = Control::new(Deadline::after(std::time::Duration::from_secs(5)));
    let mut session = read(app, &control)?.unwrap_or(PlaybackSession {
        current_track: None, queue_tracks: Vec::new(), queue_sources: Vec::new(), current_time: 0.0, playback_mode: mode.clone(),
    });
    session.playback_mode = mode;
    write(app, &session, &control)
}

fn snapshot(backend: &PlayerBackend) -> Option<PlaybackSession> {
    // An untouched player must not replace the previous session during startup.
    if !backend.session_initialized {
        return None;
    }
    let current_track = backend
        .current_source
        .as_deref()
        .and_then(|source| queue_track_for_source(backend, source))
        .or_else(|| {
            backend
                .queue_index
                .and_then(|index| backend.queue_sources.get(index))
                .and_then(|source| queue_track_for_source(backend, source))
        });
    Some(PlaybackSession {
        current_time: if current_track.is_some() && backend.current_source == backend.session_source
        {
            backend.session_position
        } else {
            0.0
        },
        current_track,
        queue_tracks: backend.queue_tracks.clone(),
        queue_sources: backend.queue_sources.clone(),
        playback_mode: queue_playback_options(backend).0,
    })
}

pub(crate) fn save_logged(app: &AppHandle) {
    if let Err(error) = save(app) {
        eprintln!("[playback-session] {error}");
    }
}

pub(crate) fn save_on_shutdown(app: &AppHandle) {
    let state = app.state::<PlayerState>();
    state.watcher_sequence.fetch_add(1, std::sync::atomic::Ordering::AcqRel);
    let result = (|| -> Result<(), String> {
        let generation = super::current_playback_generation(&state.inner)?;
        let audio = super::player_snapshot(app)?;
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        if backend.playback_generation == generation {
            record_position(&mut backend, audio.current_path.as_deref(), audio.position);
        }
        Ok(())
    })();
    if let Err(error) = result {
        eprintln!("[playback-session] unable to capture final progress: {error}");
    }
    save_logged(app);
}

pub(super) fn record_position(backend: &mut PlayerBackend, source: Option<&str>, position: f64) {
    if source.is_some()
        && source == backend.current_source.as_deref()
        && backend.session_source == backend.current_source
        && position.is_finite()
    {
        backend.session_position = position.max(0.0);
    }
}

pub(crate) fn read(app: &AppHandle,control:&Control) -> Result<Option<PlaybackSession>, String> {
    let payload = playback_domain::read(&app.state::<Domains>(),control)
        .map_err(|error|error.to_string())?;
    let session = payload.map(|raw| serde_json::from_str(&raw).map_err(|e|e.to_string())).transpose()?;
    Ok(session.map(normalize))
}

pub(crate) fn restore(app: &AppHandle, select_first_track: bool) -> Result<(), String> {
    let control = Control::new(Deadline::after(std::time::Duration::from_secs(5)));
    let mut session = read(app, &control)?.unwrap_or_else(|| PlaybackSession {
        current_track: None,
        queue_tracks: Vec::new(),
        queue_sources: Vec::new(),
        current_time: 0.0,
        playback_mode: "repeat".into(),
    });
    if session.current_track.is_none() && select_first_track {
        use crate::plugin_host::library_remote::repository::library_domain;
        session.queue_tracks = library_domain::read(&app.state::<Domains>(), library_domain::List::All, &control)
            .map_err(|error| error.message)?
            .into_iter()
            .map(super::model_track_to_queue_track)
            .collect();
        session.current_track = session.queue_tracks.first().cloned();
        session.current_time = 0.0;
    }
    if session.current_track.is_none() && session.playback_mode == "repeat" {
        return Ok(());
    }
    let behavior = crate::plugin_host::playback_remote::behavior::read(app).map_err(|error| error.message)?;
    let version = super::restore::version(app)?;
    let options = serde_json::from_value(serde_json::json!({
        "tracks": session.queue_tracks,
        "queueSources": session.queue_sources,
        "currentSource": session.current_track.as_ref().map(queue_track_source_key),
        "currentTime": session.current_time,
        "playbackMode": session.playback_mode,
        "seamlessPlayback": behavior["seamlessPlayback"],
        "crossfadePlayback": behavior["crossfadePlayback"],
        "crossfadeDurationMs": 3000
    })).map_err(|error| error.to_string())?;
    let prepared = super::restore::prepare(app, options)?;
    super::restore::commit(app, prepared, version).map(|_| ())
}

fn normalize(mut session: PlaybackSession) -> PlaybackSession {
    session.queue_tracks = session
        .queue_tracks
        .into_iter()
        .filter_map(normalize_queue_track)
        .collect();
    session.current_track = session.current_track.and_then(normalize_queue_track);
    if let Some(track) = &session.current_track {
        let key = queue_track_source_key(track);
        if !session
            .queue_tracks
            .iter()
            .any(|item| queue_track_source_key(item) == key)
        {
            session.queue_tracks.insert(0, track.clone());
        }
    }
    if session.current_track.is_none() {
        session.current_track = session.queue_tracks.first().cloned();
    }
    if crate::models::plugin_host::time::MediaSeconds::try_from(session.current_time).is_err() {
        session.current_time = 0.0;
    }
    if session.playback_mode == "once" {
        session.playback_mode = "fixed".into();
    }
    if !matches!(
        session.playback_mode.as_str(),
        "shuffle" | "fixed" | "repeat"
    ) {
        session.playback_mode = "repeat".into();
    }
    session
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_is_saved_only_for_the_current_track() {
        let mut backend = PlayerBackend::default();
        backend.current_source = Some("B".into());
        backend.session_source = Some("B".into());
        backend.session_position = 4.0;
        record_position(&mut backend, Some("A"), 95.0);
        record_position(&mut backend, None, 0.0);
        assert_eq!(backend.session_position, 4.0);
        record_position(&mut backend, Some("B"), 8.0);
        assert_eq!(backend.session_position, 8.0);
    }
}


