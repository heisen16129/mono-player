use super::{emit_queue_snapshot, queue::*, session, PlayerState};
use tauri::{AppHandle, Manager};

pub(crate) fn insert_next(app: &AppHandle, track: QueueTrack) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    let snapshot = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        insert_next_in(&mut backend, track)?
    };
    emit_queue_snapshot(app, "insert_next", &snapshot);
    Ok(snapshot)
}

fn insert_next_in(backend: &mut PlayerBackend, track: QueueTrack) -> Result<QueueSnapshot, String> {
    let track =
        normalize_queue_track(track).ok_or_else(|| "Queue track is not playable.".to_string())?;
    let source_key = queue_track_source_key(&track);
    backend
        .queue_tracks
        .retain(|item| queue_track_source_key(item) != source_key);
    backend.queue_sources.retain(|item| item != &source_key);
    let insert_index = backend
        .queue_index
        .map(|index| index.saturating_add(1).min(backend.queue_sources.len()))
        .unwrap_or(0);
    let track_insert_index = backend
        .queue_tracks
        .iter()
        .position(|item| {
            backend.queue_sources.get(insert_index) == Some(&queue_track_source_key(item))
        })
        .unwrap_or_else(|| insert_index.min(backend.queue_tracks.len()));
    backend.queue_tracks.insert(track_insert_index, track);
    backend
        .queue_sources
        .insert(insert_index, source_key.clone());
    backend.queued_next_source = Some(source_key);
    refresh_queue_index(backend);
    backend.queue_revision = backend.queue_revision.wrapping_add(1);
    let snapshot = queue_snapshot_from_backend(backend);
    Ok(snapshot)
}

pub(crate) fn append(app: &AppHandle, track: QueueTrack) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    let snapshot = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        append_in(&mut backend, track)?
    };
    emit_queue_snapshot(app, "append", &snapshot);
    Ok(snapshot)
}

fn append_in(backend: &mut PlayerBackend, track: QueueTrack) -> Result<QueueSnapshot, String> {
    let track =
        normalize_queue_track(track).ok_or_else(|| "Queue track is not playable.".to_string())?;
    let source_key = queue_track_source_key(&track);
    backend
        .queue_tracks
        .retain(|item| queue_track_source_key(item) != source_key);
    backend.queue_sources.retain(|item| item != &source_key);
    backend.queue_tracks.push(track);
    backend.queue_sources.push(source_key);
    refresh_queue_index(backend);
    backend.queue_revision = backend.queue_revision.wrapping_add(1);
    let snapshot = queue_snapshot_from_backend(backend);
    Ok(snapshot)
}

pub(crate) fn remove(app: &AppHandle, source: String) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    let snapshot = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        remove_in(&mut backend, source)?
    };
    emit_queue_snapshot(app, "remove", &snapshot);
    Ok(snapshot)
}

fn remove_in(backend: &mut PlayerBackend, source: String) -> Result<QueueSnapshot, String> {
    let source = normalize_queue_source(&source)
        .ok_or_else(|| "Queue source is not playable.".to_string())?;
    let source_key = queue_source_key_for_source(&backend.queue_tracks, &source).unwrap_or(source);
    backend
        .queue_tracks
        .retain(|item| queue_track_source_key(item) != source_key);
    backend.queue_sources.retain(|item| item != &source_key);
    if backend.queued_next_source.as_deref() == Some(source_key.as_str()) {
        backend.queued_next_source = None;
    }
    refresh_queue_index(backend);
    backend.queue_revision = backend.queue_revision.wrapping_add(1);
    let snapshot = queue_snapshot_from_backend(backend);
    Ok(snapshot)
}

pub(crate) fn set_mode(app: &AppHandle, playback_mode: String) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
    let previous = (queue_playback_options(&backend).0, backend.queue_sources.clone(), backend.queue_index, backend.queued_next_source.clone());
    set_playback_mode_backend(&mut backend, playback_mode);
    let revision = backend.queue_revision;
    drop(backend);
    if let Err(error) = session::save_mode(app) {
        let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
        if backend.queue_revision == revision {
            set_playback_mode_backend(&mut backend, previous.0);
            (backend.queue_sources, backend.queue_index, backend.queued_next_source) = (previous.1, previous.2, previous.3);
        }
        return Err(error);
    }
    let snapshot = queue_snapshot(&state.inner)?;
    emit_queue_snapshot(&app, "playback_mode", &snapshot);
    Ok(())
}


