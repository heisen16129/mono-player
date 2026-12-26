use super::{queue::*, queue_library, PlayerState};
use super::queue_source::{QueueOrigin, QueueSource};
use crate::{plugin_host::playback_remote::repository::playback_domain,plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};
use serde::{Deserialize, Serialize};
use crate::context::HostContext as AppHandle;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackSession<T = QueueEntry> {
    current_track: Option<T>,
    queue_tracks: Vec<T>,
    #[serde(default)]
    queue_sources: Vec<String>,
    current_time: f64,
    playback_mode: String,
    #[serde(default)]
    queue_source: Option<QueueOrigin>,
}

fn write(app: &AppHandle, session: &PlaybackSession, control: &Control) -> Result<(), String> {
    let payload = serde_json::to_string(session).map_err(|error| error.to_string())?;
    playback_domain::save(&app.state::<Domains>(), payload, control).map(|_| ()).map_err(|error| error.to_string())
}

pub fn save(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|e| e.to_string())?;
    let Some(session) = snapshot(&backend) else {
        return Ok(());
    };
    write(app, &session, &Control::new(Deadline::after(std::time::Duration::from_secs(5))))
}

// Changing mode before queue restoration must preserve the saved tracks and position.
pub fn save_mode(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|e| e.to_string())?;
    if backend.session_initialized {
        drop(backend);
        return save(app);
    }
    let mode = queue_playback_options(&backend).0;
    let control = Control::new(Deadline::after(std::time::Duration::from_secs(5)));
    let mut session = read(app, &control)?.unwrap_or(PlaybackSession {
        current_track: None, queue_tracks: Vec::new(), queue_sources: Vec::new(), current_time: 0.0, playback_mode: mode.clone(), queue_source: None,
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
        .and_then(|source| stored_track_for_source(backend, source))
        .or_else(|| {
            backend
                .queue_index
                .and_then(|index| backend.queue_sources.get(index))
                .and_then(|source| stored_track_for_source(backend, source))
        })
        .map(StoredQueueTrack::entry);
    Some(PlaybackSession {
        current_time: if current_track.is_some() && backend.current_source == backend.session_source
        {
            backend.session_position
        } else {
            0.0
        },
        current_track,
        queue_tracks: backend.queue_tracks.iter().map(StoredQueueTrack::entry).collect(),
        queue_sources: backend.queue_sources.clone(),
        playback_mode: queue_playback_options(backend).0,
        queue_source: backend.queue_source.clone(),
    })
}

pub fn save_logged(app: &AppHandle) {
    if let Err(error) = save(app) {
        eprintln!("[playback-session] {error}");
    }
}

pub fn save_on_shutdown(app: &AppHandle) {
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

pub fn read(app: &AppHandle,control:&Control) -> Result<Option<PlaybackSession>, String> {
    let payload = playback_domain::read(&app.state::<Domains>(),control)
        .map_err(|error|error.to_string())?;
    let session = payload.map(|raw| serde_json::from_str(&raw).map_err(|e|e.to_string())).transpose()?;
    Ok(session.map(normalize_options))
}

pub fn restore(app: &AppHandle, select_first_track: bool) -> Result<(), String> {
    let control = Control::new(Deadline::after(std::time::Duration::from_secs(5)));
    let saved = read(app, &control)?.unwrap_or_else(|| PlaybackSession {
        current_track: None,
        queue_tracks: Vec::new(),
        queue_sources: Vec::new(),
        current_time: 0.0,
        playback_mode: "repeat".into(),
        queue_source: None,
    });
    let (queue_tracks, current_track) = queue_library::restore_tracks(app, saved.queue_tracks, saved.current_track, &control)?;
    let mut session = normalize_tracks(PlaybackSession {
        queue_tracks,
        current_track,
        queue_sources: saved.queue_sources,
        current_time: saved.current_time,
        playback_mode: saved.playback_mode,
        queue_source: saved.queue_source,
    });
    if session.current_track.is_none() && select_first_track {
        use crate::plugin_host::library_remote::repository::library_domain::playback::library_queue_order;
        session.queue_tracks = library_queue_order(&app.state::<Domains>(), &control)
            .map_err(|error| error.message)?
            .into_iter()
            .filter(|(_, path)| !path.is_empty() && !path.contains("://"))
            .map(|(id, source)| StoredQueueTrack::Local { id, source })
            .collect();
        session.current_track = session.queue_tracks.first().cloned();
        session.current_time = 0.0;
    }
    if session.current_track.is_none() && session.playback_mode == "repeat" {
        return Ok(());
    }
    let behavior = crate::plugin_host::playback_remote::behavior::read(app).map_err(|error| error.message)?;
    let version = super::restore::version(app)?;
    let options = super::restore::RestoreOptions {
        tracks: session.queue_tracks,
        queue_sources: session.queue_sources,
        current_source: session.current_track.as_ref().map(StoredQueueTrack::source_key),
        current_time: crate::models::plugin_host::time::MediaSeconds::try_from(session.current_time)
            .map_err(|error| error.to_string())?,
        playback_mode: session.playback_mode,
        seamless_playback: behavior["seamlessPlayback"].as_bool().ok_or("Invalid seamless playback setting")?,
        crossfade_playback: behavior["crossfadePlayback"].as_bool().ok_or("Invalid crossfade playback setting")?,
        crossfade_duration_ms: 3000,
        only_if_empty: false,
        queue_source: session.queue_source,
    };
    let prepared = super::restore::prepare_stored(app, options)?;
    let load_audio = select_first_track && prepared.has_local_source();
    match super::restore::commit(app,prepared,version){
        Ok(_)=>{},
        Err(error) if error.code()==&crate::models::plugin_host::ErrorCode::Cancelled=>return Ok(()),
        Err(error)=>return Err(error.to_string()),
    }
    if load_audio {
        let state = app.state::<PlayerState>();
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        backend.pending_audio_restore = Some(backend.playback_generation);
    }
    save_logged(app);
    Ok(())
}

fn normalize_tracks(mut session: PlaybackSession<StoredQueueTrack>) -> PlaybackSession<StoredQueueTrack> {
    if let Some(track) = &session.current_track {
        let key = track.source_key();
        if !session
            .queue_tracks
            .iter()
            .any(|item| item.source_key() == key)
        {
            session.queue_tracks.insert(0, track.clone());
        }
    }
    if session.current_track.is_none() {
        session.current_track = session.queue_tracks.first().cloned();
    }
    session
}

fn normalize_options(mut session: PlaybackSession) -> PlaybackSession {
    // Keep the tracks from sessions saved with the retired source variants.
    if session.queue_source.as_ref().is_some_and(|origin|
        matches!(origin.source, QueueSource::OnlineSearch { .. })) {
        session.queue_source = None;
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
