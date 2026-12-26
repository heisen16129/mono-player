use crate::models::{deserialize_artist_string, serialize_artist_names, TrackLyrics};
use super::queue_source::QueueOrigin;
use serde::{Deserialize, Serialize};
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

static RANDOM_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Clone)]
pub(super) struct PlayerBackend {
    pub(super) direct_track: Option<QueueTrack>,
    pub(super) current_source: Option<String>,
    pub(super) queue_tracks: Vec<StoredQueueTrack>,
    pub(super) queue_source: Option<QueueOrigin>,
    pub(super) queue_sources: Vec<String>,
    pub(super) queue_index: Option<usize>,
    pub(super) queued_next_source: Option<String>,
    pub(super) playback_generation: u64,
    pub(super) playback_cancelled: Arc<AtomicBool>,
    pub(super) queue_revision: u64,
    pub(super) collection_request: u64,
    pub(super) session_position: f64,
    pub(super) session_source: Option<String>,
    pub(super) session_initialized: bool,
    pub(super) pending_audio_restore: Option<u64>,
    playback_mode: String,
    crossfade_playback: bool,
    crossfade_duration: Duration,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueTrack {
    pub(super) id: i64,
    pub(super) path: String,
    pub(super) title: String,
    #[serde(
        default,
        deserialize_with = "deserialize_artist_string",
        serialize_with = "serialize_artist_names"
    )]
    pub(super) artist: Option<String>,
    pub(super) album: Option<String>,
    pub(super) duration: Option<f64>,
    #[serde(serialize_with = "crate::plugin_host::artwork::covers::display::serialize")]
    pub(super) artwork: Option<String>,
    pub(super) lyrics: Option<TrackLyrics>,
    pub(super) source_id: Option<String>,
    pub(super) source_name: Option<String>,
    pub(super) source_provider_id: Option<String>,
    pub(super) source_raw: Option<serde_json::Value>,
    #[serde(default)]
    pub(super) quality: Option<crate::models::plugin_host::music_provider::PlaybackQuality>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueSnapshot {
    tracks: Vec<QueueEntry>,
    sources: Vec<String>,
    current_source: Option<String>,
    current_index: Option<usize>,
    pub playback_mode: String,
    pub queue_source: Option<QueueOrigin>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(untagged)]
pub enum QueueEntry {
    LibraryId(i64),
    Inline(Box<QueueTrack>),
}

#[derive(Clone)]
pub(super) enum StoredQueueTrack {
    Local { id: i64, source: String },
    Inline(Box<QueueTrack>),
}

impl StoredQueueTrack {
    pub(super) fn inline(&self) -> Option<&QueueTrack> {
        match self {
            Self::Inline(track) => Some(track),
            Self::Local { .. } => None,
        }
    }

    pub(super) fn inline_mut(&mut self) -> Option<&mut QueueTrack> {
        match self {
            Self::Inline(track) => Some(track),
            Self::Local { .. } => None,
        }
    }

    pub(super) fn path(&self) -> &str {
        match self {
            Self::Local { source, .. } => source,
            Self::Inline(track) => &track.path,
        }
    }

    pub(super) fn source_key(&self) -> String {
        match self {
            Self::Local { source, .. } => source.clone(),
            Self::Inline(track) => queue_track_source_key(track),
        }
    }

    pub(super) fn entry(&self) -> QueueEntry {
        match self {
            Self::Local { id, .. } => QueueEntry::LibraryId(*id),
            Self::Inline(track) => QueueEntry::Inline(track.clone()),
        }
    }
}

pub(super) fn restore_queue_backend(backend: &mut PlayerBackend, prepared: PlayerBackend) {
    replace_queue_backend(backend, prepared);
    super::next_playback_generation(backend);
}

pub(super) fn replace_queue_backend(backend: &mut PlayerBackend, prepared: PlayerBackend) {
    backend.direct_track = prepared.direct_track;
    backend.current_source = prepared.current_source;
    backend.queue_tracks = prepared.queue_tracks;
    backend.queue_source = prepared.queue_source;
    backend.queue_sources = prepared.queue_sources;
    backend.queue_index = prepared.queue_index;
    backend.queued_next_source = prepared.queued_next_source;
    backend.playback_mode = prepared.playback_mode;
    backend.crossfade_playback = prepared.crossfade_playback;
    backend.crossfade_duration = prepared.crossfade_duration;
    backend.queue_revision = backend.queue_revision.wrapping_add(1);
}

impl Default for PlayerBackend {
    fn default() -> Self {
        Self {
            session_position: 0.0,
            session_source: None,
            session_initialized: false,
            pending_audio_restore: None,
            direct_track: None,
            current_source: None,
            queue_tracks: Vec::new(),
            queue_source: None,
            queue_sources: Vec::new(),
            queue_index: None,
            queued_next_source: None,
            playback_generation: 0,
            playback_cancelled: Arc::new(AtomicBool::new(false)),
            queue_revision: 0,
            collection_request: 0,
            playback_mode: "repeat".to_string(),
            crossfade_playback: false,
            crossfade_duration: Duration::from_millis(3000),
        }
    }
}

pub(super) fn set_queue_backend(
    backend: &mut PlayerBackend,
    tracks: Vec<StoredQueueTrack>,
    current_source: Option<&str>,
    playback_mode: String,
    _seamless_playback: bool,
    crossfade_playback: bool,
    crossfade_duration_ms: u64,
) {
    backend.queue_revision = backend.queue_revision.wrapping_add(1);
    let mut seen = std::collections::HashSet::new();
    let next_queue_tracks: Vec<StoredQueueTrack> = tracks
        .into_iter()
        .filter(|track| seen.insert(queue_entry_identity(track)))
        .collect();
    let next_playback_mode = normalize_playback_mode(playback_mode);
    let active_source = current_source
        .map(str::trim)
        .filter(|source| !source.is_empty())
        .or(backend.current_source.as_deref())
        .and_then(|source| {
            backend.direct_track.as_ref().filter(|track| track.path == source).map(queue_track_source_key)
                .or_else(|| queue_source_key_for_source(&next_queue_tracks, source))
                .or_else(|| normalize_queue_source(source))
        });
    let next_queue_sources = build_play_order_sources(
        &next_queue_tracks,
        active_source.as_deref(),
        &next_playback_mode,
    );
    backend.queue_tracks = next_queue_tracks;
    backend.queue_source = None;
    backend.queue_sources = next_queue_sources;
    backend.playback_mode = next_playback_mode;
    backend.crossfade_playback = crossfade_playback;
    backend.crossfade_duration = Duration::from_millis(crossfade_duration_ms.clamp(300, 30_000));

    backend.queue_index = active_source
        .as_deref()
        .and_then(|source| queue_order_index_for_source(backend, source));
    if !backend
        .queued_next_source
        .as_ref()
        .is_some_and(|source| backend.queue_sources.iter().any(|item| item == source))
    {
        backend.queued_next_source = None;
    }
}

pub(super) fn set_playback_mode_backend(backend: &mut PlayerBackend, playback_mode: String) {
    backend.queue_revision = backend.queue_revision.wrapping_add(1);
    let next_playback_mode = normalize_playback_mode(playback_mode);
    let active_source = backend.current_source.as_deref().and_then(|source| {
        queue_source_key_for_source(&backend.queue_tracks, source)
            .or_else(|| normalize_queue_source(source))
    });

    backend.queue_sources = build_play_order_sources(
        &backend.queue_tracks,
        active_source.as_deref(),
        &next_playback_mode,
    );
    backend.playback_mode = next_playback_mode;
    backend.queue_index = active_source
        .as_deref()
        .and_then(|source| queue_order_index_for_source(backend, source));
    if !backend
        .queued_next_source
        .as_ref()
        .is_some_and(|source| backend.queue_sources.iter().any(|item| item == source))
    {
        backend.queued_next_source = None;
    }
}

fn normalize_playback_mode(playback_mode: String) -> String {
    match playback_mode.as_str() {
        "shuffle" | "fixed" => playback_mode,
        _ => "repeat".to_string(),
    }
}

pub(super) fn initial_queue_source(
    backend: &PlayerBackend,
    requested_source: Option<&str>,
) -> Option<(String, usize)> {
    if backend.queue_sources.is_empty() {
        return None;
    }

    if let Some(source) = requested_source
        .map(str::trim)
        .filter(|source| !source.is_empty())
        .and_then(|source| {
            queue_source_key_for_source(&backend.queue_tracks, source)
                .or_else(|| normalize_queue_source(source))
        })
    {
        if let Some(index) = queue_order_index_for_source(backend, &source) {
            if queue_source_exists_for_backend(backend, &source) {
                return Some((source, index));
            }
        }
    }

    let index = match backend.playback_mode.as_str() {
        "shuffle" if backend.queue_sources.len() > 1 => random_valid_queue_index(backend, None),
        _ => first_valid_queue_index(backend),
    }?;

    queue_source_at(backend, index)
}

pub(super) fn previous_queue_source(
    state: &Arc<Mutex<PlayerBackend>>,
) -> Result<Option<(String, usize)>, String> {
    let mut backend = state.lock().map_err(|err| err.to_string())?;
    if backend.queue_sources.is_empty() {
        return Ok(None);
    }

    let previous_index = previous_queue_index(&mut backend);

    Ok(previous_index.and_then(|index| queue_source_at(&backend, index)))
}

pub(super) fn next_queue_source(
    state: &Arc<Mutex<PlayerBackend>>,
) -> Result<Option<(String, usize)>, String> {
    let mut backend = state.lock().map_err(|err| err.to_string())?;
    Ok(next_queue_source_from_backend(&mut backend))
}

pub(super) fn next_queue_source_from_backend(
    backend: &mut PlayerBackend,
) -> Option<(String, usize)> {
    if backend.queue_sources.is_empty() {
        return None;
    }

    if let Some(source) = backend.queued_next_source.take() {
        if let Some(index) = queue_order_index_for_source(backend, &source) {
            if queue_source_exists_for_backend(backend, &source) {
                return Some((source, index));
            }
        }
    }

    let next_index = next_queue_index(backend);

    next_index.and_then(|index| queue_source_at(backend, index))
}

pub(super) fn next_queue_source_after_failure(
    state: &Arc<Mutex<PlayerBackend>>,
) -> Result<Option<(String, usize)>, String> {
    let backend = state.lock().map_err(|err| err.to_string())?;
    if backend.queue_sources.len() <= 1 {
        return Ok(None);
    }

    let current_index = current_queue_index(&backend).unwrap_or(0);
    Ok(next_valid_queue_index(&backend, current_index)
        .and_then(|index| queue_source_at(&backend, index))
        .filter(|(source, _)| backend.current_source.as_deref() != Some(source.as_str())))
}

pub(super) fn queue_snapshot(state: &Arc<Mutex<PlayerBackend>>) -> Result<QueueSnapshot, String> {
    let mut backend = state.lock().map_err(|err| err.to_string())?;
    Ok(queue_snapshot_from_backend(&mut backend))
}

pub(super) fn queue_snapshot_from_backend(backend: &PlayerBackend) -> QueueSnapshot {
    QueueSnapshot {
        tracks: backend.queue_tracks.iter().map(StoredQueueTrack::entry).collect(),
        sources: backend.queue_sources.clone(),
        current_source: backend.current_source.clone(),
        current_index: backend.queue_index,
        playback_mode: backend.playback_mode.clone(),
        queue_source: backend.queue_source.clone(),
    }
}

#[cfg(test)]
mod queue_entries_tests {
    use super::*;
    use serde_json::{json, to_value};

    #[test]
    fn compact_snapshot_preserves_order_and_only_replaces_matching_local_tracks() {
        let track = |id, path, provider| {
            serde_json::from_value::<QueueTrack>(json!({
                "id": id, "path": path, "title": "Track", "sourceProviderId": provider
            })).unwrap()
        };
        let library_paths = [(1, "D:/Music/a.flac".into()), (3, "D:/Music/other.flac".into())].into();
        let backend = PlayerBackend {
            queue_tracks: vec![
                track(1, "D:/Music/a.flac", None),
                track(2, "https://example.com/b", Some("provider")),
                track(3, "D:/Downloads/c.flac", None),
            ].into_iter().map(|track| super::super::queue_library::store_track(track, &library_paths)).collect(),
            queue_sources: vec!["https://example.com/b".into(), "D:/Music/a.flac".into(), "D:/Downloads/c.flac".into()],
            current_source: Some("https://example.com/b".into()),
            queue_index: Some(0),
            playback_mode: "shuffle".into(),
            ..PlayerBackend::default()
        };
        assert!(matches!(backend.queue_tracks[0], StoredQueueTrack::Local { id: 1, .. }));
        let snapshot = to_value(queue_snapshot_from_backend(&backend)).unwrap();
        assert_eq!(snapshot["tracks"][0], json!(1));
        assert_eq!(snapshot["tracks"][1]["sourceProviderId"], "provider");
        assert_eq!(snapshot["tracks"][2]["path"], "D:/Downloads/c.flac");
        assert_eq!(snapshot["sources"], json!(backend.queue_sources));
        assert_eq!(snapshot["currentIndex"], 0);
    }
}

pub(super) fn queue_playback_options(backend: &PlayerBackend) -> (String, bool, u64) {
    (
        backend.playback_mode.clone(),
        backend.crossfade_playback,
        backend.crossfade_duration.as_millis() as u64,
    )
}

pub(super) fn refresh_queue_index(backend: &mut PlayerBackend) {
    if backend.queue_tracks.is_empty() {
        backend.queue_source = None;
    }
    if let Some(index) = backend.queue_index {
        let current=backend.current_source.as_deref().and_then(|source|queue_source_key_for_source(&backend.queue_tracks,source));
        if current.as_ref().is_some_and(|key|backend.queue_sources.get(index)==Some(key)) { return; }
    }
    backend.queue_index = backend
        .current_source
        .as_ref()
        .and_then(|source| queue_order_index_for_source(backend, source));
}


pub(super) fn normalize_queue_source(source: &str) -> Option<String> {
    let source = source.trim();
    if is_rust_playable_source(source) {
        Some(source.to_string())
    } else {
        None
    }
}

fn queue_entry_identity(track: &StoredQueueTrack) -> String {
    let key = track.source_key();
    if is_rust_playable_url(&key) || is_plugin_queue_source(&key) { key }
    else { crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(&key) }
}

pub(super) fn normalize_queue_track(mut track: QueueTrack) -> Option<QueueTrack> {
    track.path = track.path.trim().to_string();
    if is_rust_playable_source(&track.path)
        && (!is_plugin_queue_source(&track.path)
            || (track
                .source_provider_id
                .as_deref()
                .is_some_and(|value| !value.trim().is_empty())
                && track
                    .source_id
                    .as_deref()
                    .is_some_and(|value| !value.trim().is_empty())))
    {
        Some(track)
    } else {
        None
    }
}

pub(super) fn is_rust_playable_url(source: &str) -> bool {
    source.starts_with("http://") || source.starts_with("https://")
}

pub(super) fn is_plugin_queue_source(source: &str) -> bool {
    source.trim().starts_with("plugin://")
}

fn is_rust_playable_source(source: &str) -> bool {
    let source = source.trim();
    !source.is_empty()
        && (is_rust_playable_url(source)
            || is_plugin_queue_source(source)
            || !source.contains("://"))
}

fn queue_source_exists(source: &str) -> bool {
    let source = source.trim();
    if !is_rust_playable_source(source) {
        return false;
    }
    if is_rust_playable_url(source) {
        return true;
    }
    if is_plugin_queue_source(source) {
        return true;
    }

    crate::plugin_host::storage_files::local::is_file(source)
}

pub(super) fn queue_track_source_key(track: &QueueTrack) -> String {
    if track.source_provider_id.as_deref().is_some_and(super::provider::is_standard){
        if let Some(source)=queue_track_plugin_source_key(track){return source;}
    }
    let path = track.path.trim();
    if !path.is_empty() && !is_rust_playable_url(path) && !is_plugin_queue_source(path) {
        return track.path.clone();
    }

    queue_track_plugin_source_key(track).unwrap_or_else(|| track.path.clone())
}

pub(super) fn queue_track_plugin_source_key(track: &QueueTrack) -> Option<String> {
    match (
        track.source_provider_id.as_deref(),
        track.source_id.as_deref(),
    ) {
        (Some(provider_id), Some(source_id))
            if !provider_id.trim().is_empty() && !source_id.trim().is_empty() =>
        {
            Some(format!(
                "plugin://{}/{}",
                provider_id.trim(),
                source_id.trim()
            ))
        }
        _ => None,
    }
}

pub(super) fn build_play_order_sources(
    tracks: &[StoredQueueTrack],
    active_source: Option<&str>,
    playback_mode: &str,
) -> Vec<String> {
    let mut sources = tracks
        .iter()
        .map(StoredQueueTrack::source_key)
        .collect::<Vec<_>>();
    if playback_mode != "shuffle" || sources.len() <= 1 {
        return sources;
    }

    for index in (1..sources.len()).rev() {
        let swap_index = random_usize(index + 1);
        sources.swap(index, swap_index);
    }

    if let Some(active_source) = active_source {
        if let Some(index) = sources.iter().position(|source| source == active_source) {
            sources.swap(0, index);
        }
    }

    sources
}

pub(super) fn queue_source_key_for_source(tracks: &[StoredQueueTrack], source: &str) -> Option<String> {
    let source = source.trim();
    if source.is_empty() {
        return None;
    }

    tracks.iter().find_map(|track| {
        let key = track.source_key();
        (key == source || track.path() == source || (!key.contains("://") && !source.contains("://")
            && crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(&key) == crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(source))).then_some(key)
    })
}

pub(super) fn queue_order_index_for_source(backend: &PlayerBackend, source: &str) -> Option<usize> {
    let source_key = queue_source_key_for_source(&backend.queue_tracks, source)
        .unwrap_or_else(|| source.to_string());
    backend
        .queue_sources
        .iter()
        .position(|item| item == &source_key)
}

pub(super) fn queue_track_for_source(backend: &PlayerBackend, source: &str) -> Option<QueueTrack> {
    stored_track_for_source(backend, source).and_then(StoredQueueTrack::inline).cloned()
}

pub(super) fn stored_track_for_source<'a>(backend: &'a PlayerBackend, source: &str) -> Option<&'a StoredQueueTrack> {
    backend
        .queue_tracks
        .iter()
        .find(|track| {
            track.path() == source
                || track.inline().is_some_and(|track| queue_track_plugin_source_key(track).as_deref() == Some(source))
        })
}

pub(super) fn plugin_queue_source_for_identity(
    backend: &PlayerBackend,
    provider_id: &str,
    source_id: &str,
) -> Option<(String, Option<usize>)> {
    let provider_id = provider_id.trim();
    let source_id = source_id.trim();
    if provider_id.is_empty() || source_id.is_empty() {
        return None;
    }

    let plugin_source = format!("plugin://{provider_id}/{source_id}");
    let track = backend.queue_tracks.iter().filter_map(StoredQueueTrack::inline).find(|track| {
        track.source_provider_id.as_deref().map(str::trim) == Some(provider_id)
            && track.source_id.as_deref().map(str::trim) == Some(source_id)
    })?;
    let track_key = queue_track_source_key(track);
    let queue_index = backend
        .queue_sources
        .iter()
        .position(|item| item == &plugin_source || item == &track_key || item == &track.path);

    Some((plugin_source, queue_index))
}

pub(super) fn ensure_plugin_queue_track_for_backend(
    backend: &mut PlayerBackend,
    track: QueueTrack,
) -> Option<(String, Option<usize>)> {
    let plugin_source = queue_track_plugin_source_key(&track)?;
    if let Some((source, queue_index)) = plugin_queue_source_for_identity(
        backend,
        track.source_provider_id.as_deref().unwrap_or(""),
        track.source_id.as_deref().unwrap_or(""),
    ) {
        return Some((source, queue_index));
    }

    backend.queue_tracks.push(StoredQueueTrack::Inline(Box::new(track)));
    backend.queue_sources.push(plugin_source.clone());
    Some((plugin_source, backend.queue_sources.len().checked_sub(1)))
}

pub(super) fn current_plugin_queue_source_for_backend(
    backend: &PlayerBackend,
) -> Option<(String, Option<usize>)> {
    let current_source = backend.current_source.as_deref()?.trim();
    if current_source.is_empty() {
        return None;
    }

    if let Some(track) = backend.direct_track.as_ref().filter(|track| track.path == current_source || queue_track_source_key(track) == current_source) {
        if let Some(source) = queue_track_plugin_source_key(track) {
            let index = queue_order_index_for_source(backend, &source);
            return Some((source, index));
        }
    }

    let queue_source = queue_source_key_for_source(&backend.queue_tracks, current_source)
        .unwrap_or_else(|| current_source.to_string());
    if is_plugin_queue_source(&queue_source) {
        let queue_index = backend
            .queue_sources
            .iter()
            .position(|item| item == &queue_source)
            .or(backend.queue_index);
        return Some((queue_source, queue_index));
    }

    if let Some(source) = queue_track_for_source(backend, current_source)
        .and_then(|track| queue_track_plugin_source_key(&track))
    {
        let queue_index = backend
            .queue_sources
            .iter()
            .position(|item| item == &queue_source || item == current_source)
            .or(backend.queue_index);
        return Some((source, queue_index));
    }

    let queue_index = backend.queue_index?;
    let indexed_source = backend.queue_sources.get(queue_index)?;
    let indexed_queue_source = queue_source_key_for_source(&backend.queue_tracks, indexed_source)
        .unwrap_or_else(|| indexed_source.clone());
    if is_plugin_queue_source(&indexed_queue_source) {
        return Some((indexed_queue_source, Some(queue_index)));
    }

    queue_track_for_source(backend, indexed_source)
        .and_then(|track| queue_track_plugin_source_key(&track))
        .or_else(|| {
            backend
                .queue_tracks
                .get(queue_index)
                .and_then(StoredQueueTrack::inline)
                .and_then(queue_track_plugin_source_key)
        })
        .map(|source| (source, Some(queue_index)))
}

pub(super) fn queue_source_exists_for_backend(backend: &PlayerBackend, source: &str) -> bool {
    if is_plugin_queue_source(source) && queue_track_for_source(backend, source).is_some() {
        return true;
    }

    queue_source_exists(source)
}

fn queue_source_at(backend: &PlayerBackend, index: usize) -> Option<(String, usize)> {
    backend
        .queue_sources
        .get(index)
        .filter(|source| queue_source_exists_for_backend(backend, source))
        .cloned()
        .map(|source| (source, index))
}

fn first_valid_queue_index(backend: &PlayerBackend) -> Option<usize> {
    backend
        .queue_sources
        .iter()
        .position(|source| queue_source_exists_for_backend(backend, source))
}

fn current_queue_index(backend: &PlayerBackend) -> Option<usize> {
    backend.queue_index.or_else(|| {
        backend
            .current_source
            .as_ref()
            .and_then(|source| {
                queue_order_index_for_source(backend, source).or_else(|| {
                    let track = backend.direct_track.as_ref().filter(|track| track.path == *source)?;
                    queue_order_index_for_source(backend, &queue_track_source_key(track))
                })
            })
    })
}

fn next_queue_index(backend: &mut PlayerBackend) -> Option<usize> {
    if let Some(source) = backend.queued_next_source.take() {
        if let Some(index) = queue_order_index_for_source(backend, &source) {
            return Some(index);
        }
    }

    calculate_next_queue_index(backend)
}

fn calculate_next_queue_index(backend: &PlayerBackend) -> Option<usize> {
    if backend.queue_sources.is_empty() {
        return None;
    }

    if let Some(source) = backend.queued_next_source.as_deref() {
        if let Some(index) = queue_order_index_for_source(backend, source) {
            return Some(index);
        }
    }

    let current_index = current_queue_index(backend).unwrap_or(0);
    match backend.playback_mode.as_str() {
        "fixed" => Some(current_index),
        _ => next_valid_queue_index(backend, current_index),
    }
}

fn previous_queue_index(backend: &mut PlayerBackend) -> Option<usize> {
    calculate_previous_queue_index(backend)
}

fn calculate_previous_queue_index(backend: &PlayerBackend) -> Option<usize> {
    if backend.queue_sources.is_empty() {
        return None;
    }

    let current_index = current_queue_index(backend).unwrap_or(0);
    match backend.playback_mode.as_str() {
        "fixed" => Some(current_index),
        _ => previous_valid_queue_index(backend, current_index),
    }
}

fn next_valid_queue_index(backend: &PlayerBackend, current_index: usize) -> Option<usize> {
    let len = backend.queue_sources.len();
    for offset in 1..=len {
        let index = (current_index + offset) % len;
        if queue_source_exists_for_backend(backend, &backend.queue_sources[index]) {
            return Some(index);
        }
    }
    None
}

fn previous_valid_queue_index(backend: &PlayerBackend, current_index: usize) -> Option<usize> {
    let len = backend.queue_sources.len();
    for offset in 1..=len {
        let index = (current_index + len - offset) % len;
        if queue_source_exists_for_backend(backend, &backend.queue_sources[index]) {
            return Some(index);
        }
    }
    None
}

pub(super) fn random_next_queue_source(backend: &PlayerBackend) -> Option<(String, usize)> {
    let index = random_valid_queue_index(backend, current_queue_index(backend))?;
    queue_source_at(backend, index)
}

fn random_valid_queue_index(
    backend: &PlayerBackend,
    excluded_index: Option<usize>,
) -> Option<usize> {
    let mut candidates = backend
        .queue_sources
        .iter()
        .enumerate()
        .filter_map(|(index, source)| {
            (Some(index) != excluded_index && queue_source_exists_for_backend(backend, source))
                .then_some(index)
        })
        .collect::<Vec<_>>();

    if candidates.is_empty() {
        if let Some(index) = excluded_index {
            if queue_source_exists_for_backend(backend, &backend.queue_sources[index]) {
                candidates.push(index);
            }
        }
    }

    candidates.get(random_usize(candidates.len())).copied()
}

fn random_usize(max: usize) -> usize {
    if max == 0 {
        return 0;
    }

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos() as u64)
        .unwrap_or(0);
    let counter = RANDOM_COUNTER.fetch_add(0x9e37_79b9_7f4a_7c15, Ordering::Relaxed);
    let mut value = now ^ counter.rotate_left(17) ^ ((max as u64) << 32);
    value ^= value << 13;
    value ^= value >> 7;
    value ^= value << 17;
    (value as usize) % max
}


