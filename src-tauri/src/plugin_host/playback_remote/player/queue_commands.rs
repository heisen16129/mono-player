use super::{emit_queue_snapshot, queue::*, queue_library::store_tracks, session, PlayerState};
use super::queue_source::{CollectionGuard, QueueOrigin};
use tauri::{AppHandle, Manager};

#[cfg(windows)]
pub(crate) fn edit_positions(app: &AppHandle, positions: Option<(usize, Option<usize>)>) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    let snapshot = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        let len = backend.queue_sources.len();
        let selected = backend.queue_index.and_then(|index| backend.queue_sources.get(index)).cloned();
        match positions {
            Some((from, Some(to))) if from < len && to < len => {
                let source = backend.queue_sources.remove(from);
                backend.queue_sources.insert(to, source);
            }
            Some((from, None)) if from < len => {
                if Some(from) == backend.queue_index { return Err("Cannot remove the current song".into()); }
                backend.queue_sources.remove(from);
            }
            Some(_) => return Err("Queue position was not found".into()),
            None => backend.queue_sources.retain(|source| Some(source) == selected.as_ref()),
        }
        backend.queue_tracks = backend.queue_sources.iter().filter_map(|source| stored_track_for_source(&backend, source).cloned()).collect();
        refresh_queue_index(&mut backend);
        backend.queue_revision = backend.queue_revision.wrapping_add(1);
        queue_snapshot_from_backend(&backend)
    };
    session::save(app)?;
    emit_queue_snapshot(app, "cli_edit", &snapshot);
    Ok(snapshot)
}

pub(crate) fn replace(app: &AppHandle, tracks: Vec<QueueTrack>, mode: String, crossfade: bool, duration: u64) -> Result<(), String> {
    let tracks = store_tracks(app, tracks.into_iter().filter_map(normalize_queue_track).collect())?;
    let state = app.state::<PlayerState>();
    let snapshot = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        let mut replacement = backend.clone();
        set_queue_backend(&mut replacement, tracks, None, mode, false, crossfade, duration);
        if replacement.queue_sources.is_empty() {
            return Err("No playable queue source.".into());
        }
        replace_queue_backend(&mut backend, replacement);
        queue_snapshot_from_backend(&backend)
    };
    emit_queue_snapshot(app, "replace", &snapshot);
    Ok(())
}

pub(crate) struct PreparedCollection(Vec<StoredQueueTrack>);

pub(crate) fn prepare_collection(app: &AppHandle, tracks: Vec<QueueTrack>) -> Result<PreparedCollection, String> {
    store_tracks(app, tracks.into_iter().filter_map(normalize_queue_track).collect()).map(PreparedCollection)
}

pub(crate) fn replace_collection(
    app: &AppHandle,
    tracks: PreparedCollection,
    origin: QueueOrigin,
    guard: CollectionGuard,
    selected_source: Option<&str>,
) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    let snapshot = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        if guard.request != backend.collection_request
            || guard.version != Some((backend.playback_generation, backend.queue_revision)) {
            return Err("Playback request was replaced.".into());
        }
        let mut replacement = backend.clone();
        let (mode, crossfade, duration) = queue_playback_options(&backend);
        set_queue_backend(&mut replacement, tracks.0, selected_source, mode, false, crossfade, duration);
        // Provider resolution may have replaced the current URL. Use the
        // selected track's stable queue identity to carry its playback index.
        if let Some(source) = selected_source {
            replacement.queue_index = queue_order_index_for_source(&replacement, source);
        }
        replacement.queue_source = Some(origin);
        replace_queue_backend(&mut backend, replacement);
        queue_snapshot_from_backend(&backend)
    };
    Ok(snapshot)
}

pub(crate) fn publish_collection(app: &AppHandle, snapshot: &QueueSnapshot) {
    emit_queue_snapshot(app, "replace_collection", snapshot);
}

pub(crate) fn insert_next(app: &AppHandle, track: QueueTrack) -> Result<QueueSnapshot, String> {
    let track = normalize_queue_track(track).ok_or("Queue track is not playable.")?;
    let mut tracks = store_tracks(app, vec![track])?;
    let state = app.state::<PlayerState>();
    let snapshot = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        insert_next_in(&mut backend, tracks.remove(0))?
    };
    emit_queue_snapshot(app, "insert_next", &snapshot);
    Ok(snapshot)
}

fn insert_next_in(backend: &mut PlayerBackend, track: StoredQueueTrack) -> Result<QueueSnapshot, String> {
    let source_key = track.source_key();
    backend
        .queue_tracks
        .retain(|item| item.source_key() != source_key);
    backend.queue_sources.retain(|item| item != &source_key);
    let insert_index = backend
        .queue_index
        .map(|index| index.saturating_add(1).min(backend.queue_sources.len()))
        .unwrap_or(0);
    let track_insert_index = backend
        .queue_tracks
        .iter()
        .position(|item| {
            backend.queue_sources.get(insert_index) == Some(&item.source_key())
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
    let tracks = append_tracks(app, vec![track])?;
    let state = app.state::<PlayerState>();
    let snapshot = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        append_in(&mut backend, tracks)?;
        queue_snapshot_from_backend(&backend)
    };
    emit_queue_snapshot(app, "append", &snapshot);
    Ok(snapshot)
}

pub(crate) fn append_many(app: &AppHandle, tracks: Vec<QueueTrack>) -> Result<usize, String> {
    let tracks = append_tracks(app, tracks)?;
    let state = app.state::<PlayerState>();
    let (appended, snapshot) = {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        let appended = append_in(&mut backend, tracks)?;
        (appended, queue_snapshot_from_backend(&backend))
    };
    emit_queue_snapshot(app, "append", &snapshot);
    Ok(appended)
}

fn append_tracks(app: &AppHandle, tracks: Vec<QueueTrack>) -> Result<Vec<StoredQueueTrack>, String> {
    let tracks = tracks.into_iter()
        .map(|track| normalize_queue_track(track).ok_or_else(|| "Queue track is not playable.".to_string()))
        .collect::<Result<Vec<_>, _>>()?;
    store_tracks(app, tracks)
}

fn append_in(backend: &mut PlayerBackend, tracks: Vec<StoredQueueTrack>) -> Result<usize, String> {
    use std::collections::HashSet;
    let mut seen = HashSet::new();
    let mut items = Vec::new();
    // Match the single-append rule (the last occurrence wins) without walking
    // or publishing the existing queue for every track. Validate before editing.
    for track in tracks.into_iter().rev() {
        let key = track.source_key();
        if seen.insert(key.clone()) { items.push((key, track)); }
    }
    let appended = items.len();
    if appended == 0 { return Ok(0); }
    backend.queue_tracks.retain(|item| !seen.contains(&item.source_key()));
    backend.queue_sources.retain(|key| !seen.contains(key));
    for (key, track) in items.into_iter().rev() {
        backend.queue_sources.push(key);
        backend.queue_tracks.push(track);
    }
    refresh_queue_index(backend);
    backend.queue_revision = backend.queue_revision.wrapping_add(1);
    Ok(appended)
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
        .retain(|item| item.source_key() != source_key);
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
    update_mode(app, |_| playback_mode)
}

pub(crate) fn toggle_mode(app: &AppHandle) -> Result<(), String> {
    update_mode(app, |current| match current {
        "shuffle" => "repeat",
        "repeat" => "fixed",
        _ => "shuffle",
    }.into())
}

fn update_mode(app: &AppHandle, select: impl FnOnce(&str) -> String) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
    let previous = (queue_playback_options(&backend).0, backend.queue_sources.clone(), backend.queue_index, backend.queued_next_source.clone());
    set_playback_mode_backend(&mut backend, select(&previous.0));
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


