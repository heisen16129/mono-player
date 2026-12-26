use super::{model_track_to_queue_track, queue::*};
use crate::plugin_host::{
    library_remote::{
        models::library_api::TrackQuery,
        repository::{library_domain::playback, track_mapping::normalized_track_path},
    },
    requests::Deadline,
    storage::{domain::Domains, sqlite::Control},
};
use std::{collections::HashMap, time::Duration};
use crate::context::HostContext as AppHandle;

fn control() -> Control {
    Control::new(Deadline::after(Duration::from_secs(5)))
}

fn is_library_candidate(track: &QueueTrack) -> bool {
    track.id > 0 && track.source_provider_id.is_none() && !track.path.contains("://")
}

pub(super) fn store_tracks(app: &AppHandle, tracks: Vec<QueueTrack>) -> Result<Vec<StoredQueueTrack>, String> {
    let ids: Vec<i64> = tracks.iter()
        .filter(|track| is_library_candidate(track))
        .map(|track| track.id)
        .collect();
    let paths = if ids.is_empty() {
        HashMap::new()
    } else {
        playback::library_paths(&app.state::<Domains>(), ids, &control()).map_err(|error| error.message)?
    };
    Ok(tracks.into_iter().map(|track| store_track(track, &paths)).collect())
}

pub(super) fn store_track(track: QueueTrack, paths: &HashMap<i64, String>) -> StoredQueueTrack {
    if is_library_candidate(&track)
        && paths.get(&track.id).is_some_and(|path| {
            path == &track.path || normalized_track_path(path) == normalized_track_path(&track.path)
        })
    {
        StoredQueueTrack::Local { id: track.id, source: track.path }
    } else {
        StoredQueueTrack::Inline(Box::new(track))
    }
}

pub(super) fn resolve_track(app: &AppHandle, id: i64) -> Result<Option<QueueTrack>, String> {
    playback::playback_track(&app.state::<Domains>(), TrackQuery { track_id: id }, &control())
        .map(|track| track.map(model_track_to_queue_track))
        .map_err(|error| error.message)
}

pub(super) fn restore_tracks(
    app: &AppHandle,
    entries: Vec<QueueEntry>,
    current: Option<QueueEntry>,
    control: &Control,
) -> Result<(Vec<StoredQueueTrack>, Option<StoredQueueTrack>), String> {
    let ids: Vec<i64> = entries.iter().chain(&current).filter_map(|entry| match entry {
        QueueEntry::LibraryId(id) => Some(*id),
        QueueEntry::Inline(track) if is_library_candidate(track) => Some(track.id),
        QueueEntry::Inline(_) => None,
    }).collect();
    let paths = if ids.is_empty() {
        HashMap::new()
    } else {
        playback::library_paths(&app.state::<Domains>(), ids, control).map_err(|error| error.message)?
    };
    let resolve = |entry| match entry {
        QueueEntry::LibraryId(id) => paths.get(&id).map(|path| StoredQueueTrack::Local { id, source: path.clone() }),
        QueueEntry::Inline(track) => normalize_queue_track(*track).map(|track| store_track(track, &paths)),
    };
    let current = current.and_then(resolve);
    Ok((entries.into_iter().filter_map(resolve).collect(), current))
}
