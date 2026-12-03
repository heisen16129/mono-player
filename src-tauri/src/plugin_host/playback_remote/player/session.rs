use super::{queue::*, PlayerState};
use crate::{plugin_host::playback_remote::repository::playback_domain,plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlaybackSession {
    current_track: Option<QueueTrack>,
    queue_tracks: Vec<QueueTrack>,
    current_time: f64,
    playback_mode: String,
}

pub(crate) fn save(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|e| e.to_string())?;
    let Some(session) = snapshot(&backend) else {
        return Ok(());
    };
    let payload = serde_json::to_string(&session).map_err(|e| e.to_string())?;
    playback_domain::save(&app.state::<Domains>(),payload,&Control::new(Deadline::after(std::time::Duration::from_secs(5)))).map(|_|()).map_err(|error|error.to_string())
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
        current_track: None, queue_tracks: Vec::new(), current_time: 0.0, playback_mode: mode.clone(),
    });
    session.playback_mode = mode;
    let payload = serde_json::to_string(&session).map_err(|e| e.to_string())?;
    playback_domain::save(&app.state::<Domains>(), payload, &control).map(|_| ()).map_err(|error| error.to_string())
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
        playback_mode: queue_playback_options(backend).0,
    })
}

pub(crate) fn save_logged(app: &AppHandle) {
    if let Err(error) = save(app) {
        eprintln!("[playback-session] {error}");
    }
}

pub(crate) fn read(app: &AppHandle,control:&Control) -> Result<Option<PlaybackSession>, String> {
    let payload = {
        playback_domain::read(&app.state::<Domains>(),control).map_err(|error|error.to_string())?
    };
    let session = payload.map(|raw| serde_json::from_str(&raw).map_err(|e|e.to_string())).transpose()?;
    Ok(session.map(normalize))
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
    if !matches!(
        session.playback_mode.as_str(),
        "shuffle" | "fixed" | "repeat" | "order" | "once"
    ) {
        session.playback_mode = "repeat".into();
    }
    session
}


