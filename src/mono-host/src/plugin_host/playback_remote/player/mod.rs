pub mod execution;
pub mod current;
use crate::models::{Track};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use crate::context::HostContext as AppHandle;

pub use crate::plugin_host::cache_host_service::files as cache;

mod queue;
pub mod queue_source;
mod queue_library;
mod recent_playback;
mod resume;
pub mod restore;
pub mod transport;
pub mod control;
pub mod diagnostics;
mod provider;
mod transition;
pub use provider::check_origin as check_provider_origin;
pub mod files;
pub mod analysis_source;
pub mod current_pcm;
pub mod queue_commands;
pub mod session;
pub mod volume;

use crate::plugin_host::playback_remote::audio::OnlineAudioCacheIdentity;
use cache::*;
pub use crate::plugin_host::cache_host_service::files::{mono_cache_dir, online_audio_cache_dir};
use queue::*;
pub use queue::{QueueTrack,QueueSnapshot};

const PLAYER_AUDIO_FRAME_POLL_INTERVAL: Duration = Duration::from_millis(33);
const PLAYER_STATE_EMIT_EVERY_AUDIO_FRAME_TICKS: u64 = 8;

pub struct PlayerState {
    inner: Arc<Mutex<PlayerBackend>>,
    watcher_sequence: std::sync::atomic::AtomicU64,
    playback_status: std::sync::atomic::AtomicU8,
    pub clock_signal: Mutex<super::clock_signal::ClockSignal>,
    cache_dir: PathBuf,
    pub cache_cleanup_revision: Arc<Mutex<u64>>,
    pub selected_lyrics: Mutex<Option<Value>>,
}

impl PlayerState {
    pub fn new(cache_dir: PathBuf) -> Self {
        let _ = crate::plugin_host::storage_files::local::create_dir_all(&cache_dir);

        let state = Self {
            inner: Arc::new(Mutex::new(PlayerBackend::default())),
            watcher_sequence: std::sync::atomic::AtomicU64::new(0),
            playback_status: std::sync::atomic::AtomicU8::new(0),
            clock_signal: Mutex::default(),
            cache_dir,
            cache_cleanup_revision: Arc::default(),
            selected_lyrics: Mutex::default(),
        };
        start_daily_cache_cleanup(state.cache_dir());
        state
    }

    pub fn cache_dir(&self) -> PathBuf {
        self.cache_dir.clone()
    }

    pub fn update_playback_status(&self, is_playing: bool, has_source: bool) -> Option<&'static str> {
        let (code, status) = match (is_playing, has_source) {
            (true, _) => (2, "playing"),
            (false, true) => (1, "paused"),
            (false, false) => (0, "stopped"),
        };
        let previous = self.playback_status.swap(code, std::sync::atomic::Ordering::AcqRel);
        (previous != code).then_some(status)
    }

    pub fn publish_track_cover_change(
        &self,
        app: &AppHandle,
        track_id: i64,
        track_path: &str,
        artwork: Option<String>,
        associated_artwork: Option<String>,
    ) {
        let cover_version = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_millis() as u64)
            .unwrap_or_default();
        let normalized_path = track_path.trim().replace('\\', "/").to_ascii_lowercase();
        if !normalized_path.is_empty() {
            match self.inner.lock() {
                Ok(mut backend) => {
                    let mut updated = false;
                    for track in backend.queue_tracks.iter_mut().filter_map(StoredQueueTrack::inline_mut) {
                        if track.path.trim().replace('\\', "/").to_ascii_lowercase()
                            == normalized_path
                        {
                            track.artwork = artwork.as_ref().map(|value| {
                                crate::plugin_host::artwork::covers::display::versioned(value, cover_version)
                            });
                            updated = true;
                        }
                    }
                    if updated {
                        let snapshot = queue_snapshot_from_backend(&backend);
                        drop(backend);
                        emit_queue_snapshot(app, "cover_changed", &snapshot);
                    }
                }
                Err(error) => {
                    eprintln!("[player://cover-changed] update queue failed: {error}");
                }
            }
        }

        let event = PlayerCoverChangedEvent {
            id: track_id,
            path: track_path.to_string(),
            artwork,
            associated_artwork,
            cover_version,
        };
        if let Err(error) = crate::plugin_host::service_events::emit(&app,"coverChanged", event) {
            eprintln!("[player://cover-changed] emit failed: {error}");
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlayerCoverChangedEvent {
    id: i64,
    path: String,
    #[serde(serialize_with = "crate::plugin_host::artwork::covers::display::serialize")]
    artwork: Option<String>,
    #[serde(serialize_with = "crate::plugin_host::artwork::covers::display::serialize")]
    associated_artwork: Option<String>,
    cover_version: u64,
}

mod snapshot;
pub use snapshot::{PlayerSnapshot,AudioFrameSnapshot};

fn next_playback_generation(backend: &mut PlayerBackend) -> u64 {
    backend.playback_cancelled.store(true,std::sync::atomic::Ordering::Release);
    backend.playback_cancelled=Arc::new(std::sync::atomic::AtomicBool::new(false));
    backend.playback_generation = backend.playback_generation.wrapping_add(1);
    backend.playback_generation
}

fn current_playback_generation(state: &Arc<Mutex<PlayerBackend>>) -> Result<u64, String> {
    let backend = state.lock().map_err(|err| err.to_string())?;
    Ok(backend.playback_generation)
}

fn ensure_current_playback_generation(
    state:&Arc<Mutex<PlayerBackend>>, generation:Option<u64>,
)->super::fault::PlaybackResult<()>{
    if let Some(expected)=generation{
        let current=current_playback_generation(state)?;
        if current!=expected{return Err(super::fault::PlaybackFault::counter("playback-generation",expected,current));}
    }
    Ok(())
}

fn read_playback_failure_action(app: &AppHandle) -> String {
    crate::plugin_host::playback_remote::behavior::read(app).ok().and_then(|value|value["onlinePlaybackFailureAction"].as_str().map(str::to_owned)).unwrap_or_else(||"pause".into())
}

struct ResolvedPlaybackSource {
    source: String,
    cache_identity: Option<OnlineAudioCacheIdentity>,
    provider_asset: Option<crate::plugin_host::remote::media_cache::Asset>,
    provider_origin: Option<crate::models::plugin_host::music_provider::SourceIdentity>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackAdvancedEvent {
    source: String,
    track: Option<QueueTrack>,
    position: f64,
}



fn publish_playback_advanced(app: &AppHandle, event: &PlaybackAdvancedEvent) {
    let native_title = event
        .track
        .as_ref()
        .map(|track| {
            [
                Some(track.title.trim()),
                track.artist.as_deref().map(str::trim),
            ]
            .into_iter()
            .flatten()
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>()
            .join(" - ")
        })
        .unwrap_or_default();
    let _=app.emit("mono-native-playback-title",native_title);
    let _ = crate::plugin_host::service_events::emit(&app,"advanced", event);
}

fn emit_queue_snapshot(app: &AppHandle, reason: &str, snapshot: &QueueSnapshot) {
    if let Ok(mut backend) = app.state::<PlayerState>().inner.lock() {
        if reason != "cover_changed" { backend.session_initialized = true; }
    }
    session::save_logged(app);
    match crate::plugin_host::service_events::emit(&app,"queue", snapshot) {
        Ok(()) => eprintln!("[player://queue] emit reason={reason}"),
        Err(error) => eprintln!("[player://queue] emit failed reason={reason} error={error}"),
    }
}

pub fn remove_library_queue_sources(
    app: &AppHandle,
    sources: Vec<String>,
) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    if sources.is_empty() {
        return queue_snapshot(&state.inner);
    }
    let normalized_sources = sources
        .iter()
        .map(|source| {
            normalize_queue_source(source)
                .ok_or_else(|| "Queue source is not playable.".to_string())
        })
        .collect::<Result<Vec<_>, _>>()?;
    let removed_current_source = {
        let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
        let source_keys = normalized_sources
            .into_iter()
            .map(|source| {
                queue_source_key_for_source(&backend.queue_tracks, &source).unwrap_or(source)
            })
            .collect::<Vec<_>>();
        let current_source_key = backend.current_source.as_deref().and_then(|source| {
            queue_source_key_for_source(&backend.queue_tracks, source)
                .or_else(|| normalize_queue_source(source))
        });
        let removed_current_source = current_source_key
            .as_ref()
            .is_some_and(|source| source_keys.contains(source));

        backend
            .queue_tracks
            .retain(|item| !source_keys.contains(&item.source_key()));
        backend
            .queue_sources
            .retain(|source| !source_keys.contains(source));
        if backend
            .queued_next_source
            .as_ref()
            .is_some_and(|source| source_keys.contains(source))
        {
            backend.queued_next_source = None;
        }
        refresh_queue_index(&mut backend);
        backend.queue_revision = backend.queue_revision.wrapping_add(1);
        removed_current_source
    };

    if removed_current_source {
        stop_playback_and_emit_state(app)?;
    }
    let snapshot = queue_snapshot(&state.inner)?;
    emit_queue_snapshot(app, "library_remove", &snapshot);
    Ok(snapshot)
}

pub fn player_snapshot(app: &AppHandle) -> Result<PlayerSnapshot, String> {
    app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>()
        .state()
}

pub fn read_queue_snapshot(app: &AppHandle) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    queue_snapshot(&state.inner)
}

pub fn queue_origin_version(app: &AppHandle) -> Result<(Option<queue_source::QueueOrigin>, (u64, u64), String, usize), String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|error| error.to_string())?;
    Ok((backend.queue_source.clone(), (backend.playback_generation, backend.queue_revision), queue_playback_options(&backend).0, backend.queue_tracks.len()))
}

pub fn begin_collection_request(app: &AppHandle) -> Result<u64, String> {
    let state = app.state::<PlayerState>();
    let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
    backend.collection_request = backend.collection_request.wrapping_add(1);
    Ok(backend.collection_request)
}

pub fn collection_track_source(track: &QueueTrack) -> String {
    queue_track_source_key(track)
}

pub fn is_current_plugin_queue_track(
    app: &AppHandle,
    provider_id: &str,
    source_id: &str,
) -> Result<bool, String> {
    let provider_id = provider_id.trim();
    let source_id = source_id.trim();
    if provider_id.is_empty() || source_id.is_empty() {
        return Ok(false);
    }

    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|err| err.to_string())?;
    let Some((current_source, _)) = current_plugin_queue_source_for_backend(&backend) else {
        return Ok(false);
    };
    Ok(current_source == format!("plugin://{provider_id}/{source_id}"))
}

pub fn model_track_to_queue_track(track: Track) -> QueueTrack {
    QueueTrack {
        quality: None,
        id: track.id,
        path: track.path,
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration: track.duration.map(|duration| duration as f64),
        artwork: track.artwork,
        lyrics: track.lyrics,
        source_id: track.source_id,
        source_name: track.source_name,
        source_provider_id: track.source_provider_id,
        source_raw: track.source_raw,
    }
}

pub fn stop_playback(app: &AppHandle) -> Result<(), String> {
    {
        let state = app.state::<PlayerState>();
        let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
        next_playback_generation(&mut backend);
    }
    app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>()
        .stop(false)?;
    let state = app.state::<PlayerState>();
    let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
    backend.current_source = None;
    refresh_queue_index(&mut backend);
    Ok(())
}

// Claim the observer identity under the same lock used to advance playback.
// A superseded recovery must not increment the sequence and evict the newer
// track's observer, even when it finishes after the replacement already plays.
fn claim_watcher(state:&Arc<Mutex<PlayerBackend>>,sequence:&std::sync::atomic::AtomicU64,generation:Option<u64>)->Option<u64>{
    let backend=state.lock().ok()?;
    if generation.is_some_and(|generation|generation!=backend.playback_generation){return None;}
    Some(sequence.fetch_add(1,std::sync::atomic::Ordering::AcqRel).wrapping_add(1))
}

fn spawn_audio_worker_state_watcher(app: AppHandle, generation: Option<u64>) {
    let Some(watcher)=({let state=app.state::<PlayerState>();claim_watcher(&state.inner,&state.watcher_sequence,generation)})else{return;};
    thread::spawn(move || {
        let mut automatic=transition::Automatic::default();
        let mut inactive_ticks = 0_u8;
        let mut state_ticks = 0_u64;
        let mut had_active_source = false;
        let mut last_online_position = 0.0_f64;
        let mut online_stalled_ticks = 0_u16;
        let mut last_audio_frame_sequence = None;
        let mut onset = super::onset::OnsetDetector::default();
        let mut cache_write_revision = 0;
        let mut recent_playback = recent_playback::RecentPlaybackTracker::default();
        loop {
            if app.state::<PlayerState>().watcher_sequence.load(std::sync::atomic::Ordering::Acquire)!=watcher{break;}
            if let Some(expected_generation) = generation {
                let player_state = app.state::<PlayerState>();
                if current_playback_generation(&player_state.inner).ok()
                    != Some(expected_generation)
                {
                    break;
                }
            }

            if let Err(error)=automatic.validate(&app){eprintln!("[playback] next-source preparation cancelled: {error}");}
            let snapshot = {
                let audio_worker = app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>();
                match audio_worker.state() {
                    Ok(snapshot) => snapshot,
                    Err(_) => break,
                }
            };

            if snapshot.cache_write_revision != cache_write_revision {
                cache_write_revision = snapshot.cache_write_revision;
                crate::plugin_host::cache_host_service::emit_changed(&app);
            }

            match automatic.tick(&app,&snapshot){
                Ok(true)=>break,
                Ok(false)=>{},
                Err(error)=>eprintln!("[playback] next-source preparation failed: {error}"),
            }

            if let Some(path) = recent_playback.observe(
                snapshot.current_path.as_deref(), snapshot.is_playing,
                snapshot.is_buffering, snapshot.last_error.as_deref().is_some_and(|error| !error.trim().is_empty()),
            ) {
                if let Err(error) = crate::plugin_host::library_remote::recent_played::record(&app, &path) {
                    eprintln!("[recently-played] {error}");
                }
            }

            {
                let state = app.state::<PlayerState>();
                if let Ok(mut backend) = state.inner.lock() {
                    if generation.is_some_and(|value| value != backend.playback_generation) { break; }
                    if state.watcher_sequence.load(std::sync::atomic::Ordering::Acquire) != watcher { break; }
                    session::record_position(&mut backend, snapshot.current_path.as_deref(), snapshot.position);
                };
            }
            if state_ticks % 30 == 0 { session::save_logged(&app); }
            state_ticks = state_ticks.wrapping_add(1);
            if let Some(audio_frame) = snapshot.audio_frame.as_ref() {
                if Some(audio_frame.sequence) != last_audio_frame_sequence {
                    last_audio_frame_sequence = Some(audio_frame.sequence);
                    crate::plugin_host::playback_remote::emit_spectrum(&app, Some(audio_frame), snapshot.position, &mut onset);
                    let _ = crate::plugin_host::service_events::emit(&app,"audioFrame", audio_frame);
                }
            }
            if snapshot.audio_frame.is_none() && last_audio_frame_sequence.take().is_some() {
                crate::plugin_host::playback_remote::emit_spectrum(&app, None, snapshot.position, &mut onset);
            }
            if state_ticks % PLAYER_STATE_EMIT_EVERY_AUDIO_FRAME_TICKS != 1 {
                thread::sleep(PLAYER_AUDIO_FRAME_POLL_INTERVAL);
                continue;
            }
            let mut state_snapshot = snapshot.clone();
            state_snapshot.audio_frame = None;
            let _ = crate::plugin_host::service_events::emit(&app,"state", &state_snapshot);

            if let Some(error) = snapshot
                .last_error
                .as_deref()
                .map(str::trim)
                .filter(|error| !error.is_empty())
            {
                let _ = handle_worker_playback_failure(&app, error, snapshot.position);
                break;
            }

            if snapshot.current_path.is_some() {
                had_active_source = true;
            }

            if snapshot.source_type.as_deref() == Some("url") && snapshot.is_playing {
                if (snapshot.position - last_online_position).abs() < 0.05 {
                    online_stalled_ticks = online_stalled_ticks.saturating_add(1);
                } else {
                    online_stalled_ticks = 0;
                    last_online_position = snapshot.position;
                }
                if online_stalled_ticks >= 40 {
                    eprintln!(
                        "[player] online playback stalled position={:.2} duration={:?}; retrying source",
                        snapshot.position,
                        snapshot.duration
                    );
                    let _ = handle_worker_playback_failure(
                        &app,
                        "Online audio playback stalled without a stream error.",
                        snapshot.position,
                    );
                    break;
                }
            } else {
                online_stalled_ticks = 0;
                last_online_position = snapshot.position;
            }

            if snapshot.current_path.is_none() {
                if had_active_source {
                    if is_premature_online_end(&app, &snapshot) {
                        eprintln!(
                            "[player] online playback ended before duration position={:.2} duration={:?}; retrying source",
                            snapshot.position,
                            snapshot.duration
                        );
                        let _ = handle_worker_playback_failure(
                            &app,
                            "Online audio stream ended before the track duration.",
                            snapshot.position,
                        );
                        had_active_source = false;
                        inactive_ticks = 0;
                        thread::sleep(PLAYER_AUDIO_FRAME_POLL_INTERVAL);
                        continue;
                    }
                    if !advance_worker_queue_after_end(&app).unwrap_or(false) {
                        let _ = crate::plugin_host::service_events::emit(&app,"ended", ());
                    }
                    had_active_source = false;
                }
                inactive_ticks = inactive_ticks.saturating_add(1);
            } else if !snapshot.is_playing {
                inactive_ticks = inactive_ticks.saturating_add(1);
            } else {
                inactive_ticks = 0;
            }

            if inactive_ticks >= 4 {
                break;
            }

            thread::sleep(PLAYER_AUDIO_FRAME_POLL_INTERVAL);
        }
        session::save_logged(&app);
    });
}

fn is_premature_online_end(app: &AppHandle, snapshot: &PlayerSnapshot) -> bool {
    if snapshot.source_type.as_deref() != Some("url") {
        return false;
    }
    let player_state = app.state::<PlayerState>();
    let Ok(backend) = player_state.inner.lock() else {
        return false;
    };
    let Some(source) = backend.current_source.as_deref() else {
        return false;
    };
    let Some(track) = queue_track_for_source(&backend, source) else {
        return false;
    };
    let Some(duration) = track.duration else {
        return false;
    };
    duration > 5.0 && snapshot.position + 2.0 < duration
}

fn handle_worker_playback_failure(
    app: &AppHandle,
    message: &str,
    position: f64,
) -> Result<bool, String> {
    eprintln!("[player] playback failed: {message}");

    match retry_current_queue_track_from_plugin(app, position, None) {
        Ok(Some(_)) => return Ok(true),
        Ok(None) => {}
        Err(error) => {
            eprintln!("[player] plugin playback retry after local failure failed: {error}")
        }
    }

    if read_playback_failure_action(app) == "next" {
        if advance_worker_queue_after_failure(app, message, None)?.is_some() {
            return Ok(true);
        }
    }

    stop_playback_and_emit_state(app)?;
    let _ = crate::plugin_host::service_events::emit(&app,"error", message.to_string());
    Ok(false)
}

fn stop_playback_and_emit_state(app: &AppHandle) -> Result<(), String> {
    let audio_worker = app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>();
    let _ = audio_worker.stop(false);

    let player_state = app.state::<PlayerState>();
    {
        let mut backend = player_state.inner.lock().map_err(|err| err.to_string())?;
        next_playback_generation(&mut backend);
        backend.current_source = None;
        refresh_queue_index(&mut backend);
    }

    if let Ok(mut snapshot) = audio_worker.state() {
        snapshot.audio_frame = None;
        let _ = crate::plugin_host::service_events::emit(&app,"state", snapshot);
    }
    Ok(())
}

fn retry_current_queue_track_from_plugin(
    app: &AppHandle,
    position: f64,
    failed_generation: Option<u64>,
) -> Result<Option<QueueSnapshot>, String> {
    if let Some(expected_generation) = failed_generation {
        let player_state = app.state::<PlayerState>();
        if current_playback_generation(&player_state.inner).ok() != Some(expected_generation) {
            return queue_snapshot(&player_state.inner).map(Some);
        }
    }

    let player_state = app.state::<PlayerState>();
    let (plugin_source, queue_index, generation) = {
        let mut backend = player_state.inner.lock().map_err(|err| err.to_string())?;
        let Some(current_source) = backend
            .current_source
            .as_deref()
            .map(str::trim)
            .filter(|source| !source.is_empty())
        else {
            return Ok(None);
        };
        let current_track = queue_track_for_source(&backend, current_source).or_else(|| {
            backend
                .queue_index
                .and_then(|index| backend.queue_tracks.get(index))
                .and_then(StoredQueueTrack::inline)
                .cloned()
        });
        let is_plugin_track = current_track.as_ref().is_some_and(|track| {
            track
                .source_provider_id
                .as_deref()
                .is_some_and(|value| !value.trim().is_empty())
                && track
                    .source_id
                    .as_deref()
                    .is_some_and(|value| !value.trim().is_empty())
        });
        if !is_plugin_track {
            return Ok(None);
        }

        let Some((plugin_source, queue_index)) = current_plugin_queue_source_for_backend(&backend)
        else {
            return Ok(None);
        };
        let generation = next_playback_generation(&mut backend);
        (plugin_source, queue_index, generation)
    };

    eprintln!("[playback] generation={generation} origin=worker reason=retry-source");
    let _ = app
        .state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>()
        .stop(false);
    match play_queue_source_raw(
        &player_state.inner,
        app,
        plugin_source,
        queue_index,
        position.max(0.0),
        false,
        None,
        Some(generation),
        None,
    ){
        Ok(snapshot)=>Ok(Some(snapshot)),
        Err(error) if error.code()==&crate::models::plugin_host::ErrorCode::Cancelled=>queue_snapshot(&player_state.inner).map(Some),
        Err(error)=>Err(error.to_string()),
    }
}

fn advance_worker_queue_after_end(app: &AppHandle) -> Result<bool, String> {
    if crate::plugin_host::sleep_timer_remote::sleep_timer::consume_finish_track_pending(app) {
        let _ = stop_playback(app);
        return Ok(false);
    }

    let player_state = app.state::<PlayerState>();
    let Some((source, next_index)) = next_queue_source(&player_state.inner)? else {
        return Ok(false);
    };
    let generation = {
        let mut backend = player_state.inner.lock().map_err(|err| err.to_string())?;
        next_playback_generation(&mut backend)
    };
    eprintln!("[playback] generation={generation} origin=worker reason=source-ended");
    play_queue_source(
        &player_state.inner,
        app,
        source,
        Some(next_index),
        Some(generation),
    )?;
    Ok(true)
}

fn advance_worker_queue_after_failure(
    app: &AppHandle,
    _message: &str,
    failed_generation: Option<u64>,
) -> Result<Option<QueueSnapshot>, String> {
    if read_playback_failure_action(app) != "next" {
        return Ok(None);
    }

    if let Some(expected_generation) = failed_generation {
        let player_state = app.state::<PlayerState>();
        if current_playback_generation(&player_state.inner).ok() != Some(expected_generation) {
            return queue_snapshot(&player_state.inner).map(Some);
        }
    }

    let player_state = app.state::<PlayerState>();
    let Some((source, next_index)) = next_queue_source_after_failure(&player_state.inner)? else {
        return Ok(None);
    };
    let generation = {
        let mut backend = player_state.inner.lock().map_err(|err| err.to_string())?;
        next_playback_generation(&mut backend)
    };
    eprintln!("[playback] generation={generation} origin=worker reason=skip-after-error");
    let _ = app
        .state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>()
        .stop(false);
    play_queue_source(
        &player_state.inner,
        app,
        source,
        Some(next_index),
        Some(generation),
    )
    .map(Some)
}



fn resolve_queue_source_authorized(
    state: &Arc<Mutex<PlayerBackend>>,
    app: &AppHandle,
    source: String,
    queue_index: Option<usize>,
    generation: Option<u64>,
    preferred_quality: Option<String>,
    deadline:crate::plugin_host::requests::Deadline,
    restore_origin:bool,
    check: &dyn Fn() -> super::fault::PlaybackResult<()>,
) -> super::fault::PlaybackResult<ResolvedPlaybackSource> {
    check()?;
    if !is_plugin_queue_source(&source) {
        return Ok(ResolvedPlaybackSource {
            source,
            cache_identity: None,
            provider_asset:None,provider_origin:None,
        });
    }

    ensure_current_playback_generation(state, generation)?;

    let track = {
        let backend = state.lock().map_err(|err| err.to_string())?;
        backend.direct_track.as_ref()
            .filter(|track| queue_track_source_key(track) == source)
            .cloned()
            .or_else(|| queue_index
            .and_then(|index| backend.queue_sources.get(index))
            .and_then(|source| queue_track_for_source(&backend, source)))
            .or_else(|| queue_track_for_source(&backend, &source))
            .ok_or_else(|| "Plugin queue track is missing.".to_string())?
    };
    let provider_id = track
        .source_provider_id
        .clone()
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "Plugin queue track is missing sourceProviderId.".to_string())?;
    if provider::is_standard(&provider_id){
        return provider::resolve(app,state,&track,&provider_id,preferred_quality.as_deref(),deadline,restore_origin,&||{check()?;ensure_current_playback_generation(state,generation)});
    }
    Err("Unsupported music source".into())
}

fn play_queue_source(
    state: &Arc<Mutex<PlayerBackend>>,
    app: &AppHandle,
    source: String,
    queue_index: Option<usize>,
    generation: Option<u64>,
) -> Result<QueueSnapshot, String> {
    let behavior=crate::plugin_host::playback_remote::behavior::read(app).map_err(|error|error.message)?;
    let crossfade=behavior["crossfadePlayback"].as_bool().unwrap_or(false);
    let fade=crossfade || behavior["fadePlayback"].as_bool().unwrap_or(false);
    let fade_duration_ms=Some(if crossfade {3000} else {700});
    play_queue_source_at_position(
        state,
        app,
        source,
        queue_index,
        0.0,
        fade,
        fade_duration_ms,
        generation,
        None,
    )
}

fn play_queue_source_at_position(
    state: &Arc<Mutex<PlayerBackend>>,
    app: &AppHandle,
    source: String,
    queue_index: Option<usize>,
    position: f64,
    fade: bool,
    fade_duration_ms: Option<u64>,
    generation: Option<u64>,
    preferred_quality: Option<String>,
) -> Result<QueueSnapshot, String> {
    match play_queue_source_raw(
        state,
        app,
        source,
        queue_index,
        position,
        fade,
        fade_duration_ms,
        generation,
        preferred_quality.clone(),
    ) {
        Ok(snapshot) => Ok(snapshot),
        Err(error) if error.code()== &crate::models::plugin_host::ErrorCode::Cancelled => queue_snapshot(state),
        Err(error) => {
            if error.code()== &crate::models::plugin_host::ErrorCode::Conflict{return Err(error.to_string());}
            let error=error.to_string();
            if let Some(snapshot) =
                retry_current_queue_track_from_plugin(app, position, generation)?
            {
                return Ok(snapshot);
            }
            if let Some(snapshot) = advance_worker_queue_after_failure(app, &error, generation)? {
                return Ok(snapshot);
            }
            stop_playback_and_emit_state(app)?;
            Err(error)
        }
    }
}



fn playback_advanced_track(
    state: &Arc<Mutex<PlayerBackend>>,
    app: &AppHandle,
    source: &str,
    queue_index: Option<usize>,
    is_online: bool,
    playback_duration: Option<f64>,
) -> Result<Option<QueueTrack>, String> {
    let entry = {
        let backend = state.lock().map_err(|err| err.to_string())?;
        backend.direct_track.as_ref().filter(|track| queue_track_source_key(track) == source || track.path == source)
            .map(|track| QueueEntry::Inline(Box::new(track.clone())))
            .or_else(|| stored_track_for_source(&backend, source).map(StoredQueueTrack::entry)).or_else(|| {
            queue_index
                .and_then(|index| backend.queue_sources.get(index))
                .and_then(|queue_source| stored_track_for_source(&backend, queue_source))
                .map(StoredQueueTrack::entry)
        })
    };
    let mut track = match entry {
        Some(QueueEntry::LibraryId(id)) => queue_library::resolve_track(app, id)?.map(|mut track| {
            track.path = source.to_string();
            track
        }),
        Some(QueueEntry::Inline(track)) => Some(*track),
        None => None,
    };

    let Some(current_track) = track.as_mut() else {
        return Ok(None);
    };

    if let Some(duration) = playback_duration.filter(|duration| *duration > 0.0) {
        current_track.duration = Some(duration);
    }

    if is_online {
        current_track.lyrics = None;
        return Ok(track);
    }

    if current_track.id > 0 {
        current_track.artwork = Some(crate::plugin_host::artwork::protocol::track_original_url(current_track.id));
    }

    let has_lyrics = current_track
        .lyrics
        .as_ref()
        .is_some_and(|lyrics| !lyrics.lyrics.is_empty());
    if has_lyrics {
        return Ok(track);
    }

    match crate::plugin_host::local_lyrics_remote::lyrics::read_local_lyrics_bundle_for_track(
        app,
        &current_track.path,
        Some(&current_track.title),
        current_track.artist.as_deref(),
    ) {
        Ok(Some(lyrics)) => {
            current_track.lyrics = Some(lyrics);
        }
        Ok(None) => {}
        Err(error) => eprintln!(
            "[playback] local lyrics failed source={} error={}",
            playback_source_label(&current_track.path),
            error
        ),
    }

    Ok(track)
}

fn play_queue_source_raw(
    _state: &Arc<Mutex<PlayerBackend>>,
    app: &AppHandle,
    source: String,
    queue_index: Option<usize>,
    position: f64,
    fade: bool,
    fade_duration_ms: Option<u64>,
    generation: Option<u64>,
    preferred_quality: Option<String>,
) -> super::fault::PlaybackResult<QueueSnapshot> {
    let prepared=transport::Prepared::selected(app,source,queue_index,position,generation,preferred_quality)?;
    let trace=uuid::Uuid::new_v4().to_string();
    eprintln!("[playback] trace={trace} origin=worker generation={}", prepared.generation);
    execution::attempt(app,None,&prepared,&trace,Some((fade,fade_duration_ms))).map_err(super::fault::PlaybackFault::from)
}

fn playback_source_label(source: &str) -> String {
    let source = source.trim();
    if let Ok(url) = reqwest::Url::parse(source) {
        return format!(
            "{}://{}{}",
            url.scheme(),
            url.host_str().unwrap_or("unknown"),
            url.path()
        );
    }
    source.to_string()
}


#[cfg(test)]
mod observer_cancellation_tests{
    use super::*;
    use std::sync::atomic::{AtomicU64,Ordering};
    #[test]
    fn stale_generation_cannot_evict_new_playback_observer(){
        let mut backend=PlayerBackend::default();backend.playback_generation=11;
        let state=Arc::new(Mutex::new(backend));let sequence=AtomicU64::new(5);
        assert_eq!(claim_watcher(&state,&sequence,Some(10)),None);
        assert_eq!(sequence.load(Ordering::Acquire),5);
        assert_eq!(claim_watcher(&state,&sequence,Some(11)),Some(6));
        assert_eq!(claim_watcher(&state,&sequence,Some(10)),None);
        assert_eq!(sequence.load(Ordering::Acquire),6);
    }
}
