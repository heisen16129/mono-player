use crate::models::{Track};
use rodio::cpal::traits::{DeviceTrait, HostTrait};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

pub(crate) mod cache;
pub(crate) mod cache_settings;
mod queue;
mod recent_playback;
mod resume;
pub(crate) mod restore;
pub(crate) mod transport;
pub(crate) mod control;
pub(crate) mod diagnostics;
mod provider;
mod transition;
pub(crate) mod public;
pub(crate) use provider::check_origin as check_provider_origin;
pub(crate) mod files;
pub(crate) mod queue_commands;
pub(crate) mod session;

use crate::workers::audio::OnlineAudioCacheIdentity;
use cache::*;
pub(crate) use cache::{mono_cache_dir, online_audio_cache_dir};
use queue::*;
pub(crate) use queue::{QueueTrack,QueueSnapshot};

const PLAYER_AUDIO_FRAME_POLL_INTERVAL: Duration = Duration::from_millis(33);
const PLAYER_STATE_EMIT_EVERY_AUDIO_FRAME_TICKS: u64 = 8;

pub(crate) struct PlayerState {
    inner: Arc<Mutex<PlayerBackend>>,
    watcher_sequence: std::sync::atomic::AtomicU64,
    cache_dir: Arc<Mutex<PathBuf>>,
    default_cache_dir: PathBuf,
}

impl PlayerState {
    pub(crate) fn new(cache_dir: PathBuf) -> Self {
        let _ = crate::plugin_host::storage_files::local::create_dir_all(&cache_dir);
        let default_cache_dir = cache_dir.clone();

        let state = Self {
            inner: Arc::new(Mutex::new(PlayerBackend::default())),
            watcher_sequence: std::sync::atomic::AtomicU64::new(0),
            cache_dir: Arc::new(Mutex::new(cache_dir)),
            default_cache_dir,
        };
        start_daily_cache_cleanup(Arc::clone(&state.cache_dir));
        state
    }

    pub(crate) fn cache_dir(&self) -> Result<PathBuf, String> {
        self.cache_dir
            .lock()
            .map(|path| path.clone())
            .map_err(|err| err.to_string())
    }

    pub(crate) fn default_cache_dir(&self) -> &Path {
        &self.default_cache_dir
    }

    pub(crate) fn cache_dir_is_current(&self, expected: &Path) -> bool {
        // Settings may hold this lock while waiting for the audio pipe. Cache
        // clearing already owns the pipe and must abort instead of waiting.
        self.cache_dir.try_lock().is_ok_and(|path| path.as_path()==expected)
    }

    pub(crate) fn publish_track_cover_change(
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
                    for track in &mut backend.queue_tracks {
                        if track.path.trim().replace('\\', "/").to_ascii_lowercase()
                            == normalized_path
                        {
                            track.artwork = artwork.as_ref().map(|value| {
                                crate::covers::display::versioned(value, cover_version)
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
    #[serde(serialize_with = "crate::covers::display::serialize")]
    artwork: Option<String>,
    #[serde(serialize_with = "crate::covers::display::serialize")]
    associated_artwork: Option<String>,
    cover_version: u64,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlayerSnapshot {
    #[serde(default)]
    pub(crate) current_path: Option<String>,
    pub(crate) position: f64,
    pub(crate) is_playing: bool,
    pub(crate) duration: Option<f64>,
    pub(crate) volume: f32,
    #[serde(default)]
    pub(crate) is_muted: bool,
    pub(crate) speed: f32,
    pub(crate) spectrum_levels: Vec<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) audio_frame: Option<AudioFrameSnapshot>,
    pub(crate) source_type: Option<String>,
    pub(crate) active_cache_path: Option<String>,
    pub(crate) is_buffering: bool,
    pub(crate) is_crossfading: bool,
    pub(crate) last_error: Option<String>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioFrameSnapshot {
    pub(crate) sequence: u64,
    pub(crate) sample_rate: u32,
    pub(crate) channels: u16,
    pub(crate) samples: Vec<f32>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioOutputDevice {
    id: String,
    name: String,
    is_default: bool,
}

fn normalize_cache_dir_path(path: &str) -> String {
    let trimmed = path.trim();
    if let Some(rest) = trimmed.strip_prefix("file:///") {
        #[cfg(target_os = "windows")]
        {
            return rest.replace('/', "\\");
        }
        #[cfg(not(target_os = "windows"))]
        {
            return format!("/{rest}");
        }
    }
    trimmed.to_string()
}

fn next_playback_generation(backend: &mut PlayerBackend) -> u64 {
    backend.playback_generation = backend.playback_generation.wrapping_add(1);
    backend.playback_generation
}

fn current_playback_generation(state: &Arc<Mutex<PlayerBackend>>) -> Result<u64, String> {
    let backend = state.lock().map_err(|err| err.to_string())?;
    Ok(backend.playback_generation)
}

fn ensure_current_playback_generation(
    state: &Arc<Mutex<PlayerBackend>>,
    generation: Option<u64>,
) -> Result<(), String> {
    if let Some(expected_generation) = generation {
        let current_generation = current_playback_generation(state)?;
        if current_generation != expected_generation {
            eprintln!(
                "[player] Playback request was replaced. expected_generation={expected_generation} current_generation={current_generation}"
            );
            return Err("Playback request was replaced.".to_string());
        }
    }
    Ok(())
}

fn read_playback_failure_action(app: &AppHandle) -> String {
    crate::plugin_host::playback_behavior_service::read(app).ok().and_then(|value|value["onlinePlaybackFailureAction"].as_str().map(str::to_owned)).unwrap_or_else(||"pause".into())
}

struct ResolvedPlaybackSource {
    source: String,
    cache_identity: Option<OnlineAudioCacheIdentity>,
    provider_asset: Option<crate::plugin_host::remote::media_cache::Asset>,
    provider_origin: Option<crate::models::plugin_host::music_provider::SourceIdentity>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlaybackAdvancedEvent {
    source: String,
    track: Option<QueueTrack>,
    position: f64,
}

fn emit_playback_advanced(app: &AppHandle, event: PlaybackAdvancedEvent) {
    if let Ok(mut backend) = app.state::<PlayerState>().inner.lock() {
        backend.session_position = event.position.max(0.0);
        backend.session_source = Some(event.source.clone());
        backend.session_initialized = true;
    }
    session::save_logged(app);
    publish_playback_advanced(app, &event);
}

fn publish_playback_advanced(app: &AppHandle, event: &PlaybackAdvancedEvent) {
    let tray_title = event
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
    crate::tray::update_tray_now_playing_in_background(app, tray_title);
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

pub(crate) fn remove_library_queue_sources(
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
            .retain(|item| !source_keys.contains(&queue_track_source_key(item)));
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

pub(crate) fn list_output_devices_backend() -> Result<Vec<AudioOutputDevice>, String> {
    let host = rodio::cpal::default_host();
    let default_name = host
        .default_output_device()
        .and_then(|device| device.name().ok());
    let devices = host.output_devices().map_err(|err| err.to_string())?;
    let mut output_devices = Vec::new();

    for device in devices {
        let name = device
            .name()
            .unwrap_or_else(|_| "Unknown output device".to_string());
        output_devices.push(AudioOutputDevice {
            id: name.clone(),
            is_default: default_name.as_deref() == Some(name.as_str()),
            name,
        });
    }

    Ok(output_devices)
}

pub(crate) fn player_snapshot(app: &AppHandle) -> Result<PlayerSnapshot, String> {
    app.state::<crate::workers::audio::AudioWorkerState>()
        .state()
}

pub(crate) fn current_track_labels(app: &AppHandle) -> Result<(String, String), String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|e| e.to_string())?;
    let track = backend.current_source.as_deref().and_then(|source| queue_track_for_source(&backend, source));
    Ok(track.map(|track| (track.title, track.artist.unwrap_or_default())).unwrap_or_else(|| ("Mono Player".into(), String::new())))
}

pub(crate) fn read_queue_snapshot(app: &AppHandle) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    queue_snapshot(&state.inner)
}

pub(crate) fn is_current_plugin_queue_track(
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

fn model_track_to_queue_track(track: Track) -> QueueTrack {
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

pub(crate) fn pause_playback(app: &AppHandle) -> Result<(), String> {
    app.state::<crate::workers::audio::AudioWorkerState>()
        .pause(false)
}

pub(crate) fn resume_playback(app: &AppHandle) -> Result<(), String> {
    resume::resume(app)
}

pub(crate) fn stop_playback(app: &AppHandle) -> Result<(), String> {
    {
        let state = app.state::<PlayerState>();
        let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
        next_playback_generation(&mut backend);
    }
    app.state::<crate::workers::audio::AudioWorkerState>()
        .stop(false)?;
    let state = app.state::<PlayerState>();
    let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
    backend.current_source = None;
    refresh_queue_index(&mut backend);
    Ok(())
}

pub(crate) fn next_playback(app: &AppHandle) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    let (source, next_index, generation) = {
        let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
        let (source, next_index) = next_queue_source_from_backend(&mut backend)
            .ok_or_else(|| "No next queue source.".to_string())?;
        let generation = next_playback_generation(&mut backend);
        (source, next_index, generation)
    };
    play_queue_source(
        &state.inner,
        app,
        source,
        Some(next_index),
        Some(generation),
    )
}

pub(crate) fn previous_playback(app: &AppHandle) -> Result<QueueSnapshot, String> {
    let state = app.state::<PlayerState>();
    let (source, previous_index) = previous_queue_source(&state.inner)?
        .ok_or_else(|| "No previous queue source.".to_string())?;
    let generation = {
        let mut backend = state.inner.lock().map_err(|err| err.to_string())?;
        next_playback_generation(&mut backend)
    };
    play_queue_source(
        &state.inner,
        app,
        source,
        Some(previous_index),
        Some(generation),
    )
}

fn spawn_audio_worker_state_watcher(app: AppHandle, generation: Option<u64>) {
    let watcher=app.state::<PlayerState>().watcher_sequence.fetch_add(1,std::sync::atomic::Ordering::AcqRel).wrapping_add(1);
    thread::spawn(move || {
        let mut automatic=transition::Automatic::default();
        let mut inactive_ticks = 0_u8;
        let mut state_ticks = 0_u64;
        let mut had_active_source = false;
        let mut last_online_position = 0.0_f64;
        let mut online_stalled_ticks = 0_u16;
        let mut last_audio_frame_sequence = 0_u64;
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
                let audio_worker = app.state::<crate::workers::audio::AudioWorkerState>();
                match audio_worker.state() {
                    Ok(snapshot) => snapshot,
                    Err(_) => break,
                }
            };

            match automatic.tick(&app,&snapshot){
                Ok(true)=>break,
                Ok(false)=>{},
                Err(error)=>eprintln!("[playback] next-source preparation failed: {error}"),
            }

            if let Some(path) = recent_playback.observe(
                snapshot.current_path.as_deref(), snapshot.is_playing,
                snapshot.is_buffering, snapshot.last_error.as_deref().is_some_and(|error| !error.trim().is_empty()),
            ) {
                if let Err(error) = crate::recent_played::record(&app, &path) {
                    eprintln!("[recently-played] {error}");
                }
            }

            {
                let state = app.state::<PlayerState>();
                if let Ok(mut backend) = state.inner.lock() {
                    if generation.is_some_and(|value| value != backend.playback_generation) { break; }
                    if snapshot.current_path.is_some() && snapshot.position.is_finite()
                        && backend.session_source == backend.current_source {
                        backend.session_position = snapshot.position.max(0.0);
                    }
                };
            }
            if state_ticks % 30 == 0 { session::save_logged(&app); }
            state_ticks = state_ticks.wrapping_add(1);
            if let Some(audio_frame) = snapshot.audio_frame.as_ref() {
                if audio_frame.sequence != last_audio_frame_sequence {
                    last_audio_frame_sequence = audio_frame.sequence;
                    let _ = crate::plugin_host::service_events::emit(&app,"audioFrame", audio_frame);
                }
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
    let audio_worker = app.state::<crate::workers::audio::AudioWorkerState>();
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
            return Err("Playback request was replaced.".to_string());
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
                .and_then(|index| backend.queue_tracks.get(index).cloned())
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

    let _ = app
        .state::<crate::workers::audio::AudioWorkerState>()
        .stop(false);
    play_queue_source_raw(
        &player_state.inner,
        app,
        plugin_source,
        queue_index,
        position.max(0.0),
        false,
        None,
        Some(generation),
        None,
    )
    .map(Some)
}

fn advance_worker_queue_after_end(app: &AppHandle) -> Result<bool, String> {
    if crate::sleep_timer::consume_finish_track_pending(app) {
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
            return Err("Playback request was replaced.".to_string());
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
    let _ = app
        .state::<crate::workers::audio::AudioWorkerState>()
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

fn resolve_queue_source_for_playback(
    state: &Arc<Mutex<PlayerBackend>>,
    app: &AppHandle,
    source: String,
    queue_index: Option<usize>,
    generation: Option<u64>,
    preferred_quality: Option<String>,
) -> Result<ResolvedPlaybackSource, String> {
    resolve_queue_source_authorized(state, app, source, queue_index, generation, preferred_quality, crate::plugin_host::requests::Deadline::after(Duration::from_secs(30)), false, &|| Ok(()))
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
    check: &dyn Fn() -> Result<(), String>,
) -> Result<ResolvedPlaybackSource, String> {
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
        queue_index
            .and_then(|index| backend.queue_sources.get(index))
            .and_then(|source| queue_track_for_source(&backend, source))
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
    let behavior=crate::plugin_host::playback_behavior_service::read(app).map_err(|error|error.message)?;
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
        Err(error) if error == "Playback request was replaced." => queue_snapshot(state),
        Err(error) => {
            if error=="Audio command outcome is unknown"{return Err(error);}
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

fn set_pending_queue_source(
    state: &Arc<Mutex<PlayerBackend>>,
    source: &str,
    queue_index: Option<usize>,
) -> Result<(), String> {
    let mut backend = state.lock().map_err(|err| err.to_string())?;
    backend.current_source = Some(source.to_string());
    backend.queue_index = queue_index;
    Ok(())
}

fn playback_advanced_track(
    state: &Arc<Mutex<PlayerBackend>>,
    app: &AppHandle,
    source: &str,
    queue_index: Option<usize>,
    is_online: bool,
    playback_duration: Option<f64>,
) -> Result<Option<QueueTrack>, String> {
    let mut track = {
        let backend = state.lock().map_err(|err| err.to_string())?;
        queue_track_for_source(&backend, source).or_else(|| {
            queue_index
                .and_then(|index| backend.queue_sources.get(index))
                .and_then(|queue_source| queue_track_for_source(&backend, queue_source))
        })
    };

    let Some(current_track) = track.as_mut() else {
        return Ok(None);
    };

    if let Some(duration) = playback_duration.filter(|duration| *duration > 0.0) {
        current_track.duration = Some(duration);
        let track_key = queue_track_source_key(current_track);
        let mut backend = state.lock().map_err(|err| err.to_string())?;
        if let Some(queue_track) = backend
            .queue_tracks
            .iter_mut()
            .find(|item| queue_track_source_key(item) == track_key)
        {
            queue_track.duration = Some(duration);
        }
    }

    if is_online {
        current_track.lyrics = None;
        return Ok(track);
    }

    current_track.artwork = match app
        .state::<PlayerState>()
        .cache_dir()
        .and_then(|cache_root| {
            crate::covers::cached_cover_files_in(&cache_root, Path::new(&current_track.path))
        }) {
        Ok(cover_files) => cover_files.map(|files| files.original_url),
        Err(error) => {
            eprintln!(
                "[playback] local artwork failed source={} error={}",
                playback_source_label(&current_track.path),
                error
            );
            None
        }
    };

    let has_lyrics = current_track
        .lyrics
        .as_ref()
        .is_some_and(|lyrics| !lyrics.lyrics.is_empty());
    if has_lyrics {
        return Ok(track);
    }

    match crate::lyrics::read_local_lyrics_bundle_for_track(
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
    let started_at = Instant::now();
    let is_online = is_plugin_queue_source(&source) || is_rust_playable_url(&source);
    let requested_source_label = playback_source_label(&source);
    eprintln!(
        "[playback] start source={} queue_index={:?} position={:.2}",
        requested_source_label, queue_index, position
    );
    set_pending_queue_source(state, &source, queue_index)?;
    let resolved = match resolve_queue_source_for_playback(
        state,
        app,
        source,
        queue_index,
        generation,
        preferred_quality,
    ) {
        Ok(source) => source,
        Err(error) if error == "Playback request was replaced." => return queue_snapshot(state),
        Err(error) => {
            eprintln!(
                "[playback] resolve failed source={} elapsed_ms={} error={}",
                requested_source_label,
                started_at.elapsed().as_millis(),
                error
            );
            return Err(error);
        }
    };
    if let Some(origin)=&resolved.provider_origin{provider::check_origin(app,origin)?;}
    let source = resolved.source;
    let cache_identity = resolved.cache_identity;
    let audio_worker = app.state::<crate::workers::audio::AudioWorkerState>();
    if is_rust_playable_url(&source) {
        if let Err(error) = audio_worker.play_url(
            source.clone(),
            true,
            fade,
            fade_duration_ms,
            cache_identity.clone(),
        ) {
            if let Some(identity) = &cache_identity {
                audio_worker.remove_cached_track(identity);
            }
            eprintln!(
                "[playback] audio url failed source={} elapsed_ms={} error={}",
                playback_source_label(&source),
                started_at.elapsed().as_millis(),
                error
            );
            return Err(error);
        }
    } else {
        let path = PathBuf::from(source.trim());
        if !crate::plugin_host::storage_files::local::is_file(&path) {
            let error = "Audio file does not exist.".to_string();
            eprintln!(
                "[playback] local file failed source={} elapsed_ms={} error={}",
                playback_source_label(&source),
                started_at.elapsed().as_millis(),
                error
            );
            return Err(error);
        }
        let result=if let Some(asset)=resolved.provider_asset{let origin=asset.receipt.source.clone();audio_worker.play_provider_media(app,asset,fade,fade_duration_ms,&||{ensure_current_playback_generation(state,generation)?;provider::check_origin(app,&origin)})}else{audio_worker.play_authorized_file(app,source.clone(), fade, fade_duration_ms)};
        if let Err(error) = result {
            if let Some(identity) = &cache_identity {
                audio_worker.remove_cached_track(identity);
            }
            eprintln!(
                "[playback] local audio failed source={} elapsed_ms={} error={}",
                playback_source_label(&source),
                started_at.elapsed().as_millis(),
                error
            );
            return Err(error);
        }
    }
    if position > 0.0 {
        audio_worker.seek(position)?;
    }
    let playback_duration = audio_worker
        .state()
        .ok()
        .and_then(|snapshot| snapshot.duration)
        .filter(|duration| *duration > 0.0);

    {
        let mut backend = state.lock().map_err(|err| err.to_string())?;
        backend.current_source = Some(source.clone());
        backend.queue_index = queue_index;
    }

    let advanced_track = playback_advanced_track(
        state,
        app,
        &source,
        queue_index,
        is_online,
        playback_duration,
    )?;
    let snapshot = queue_snapshot(state)?;
    let source_label = playback_source_label(&source);
    let advanced_event = PlaybackAdvancedEvent {
        source: source.clone(),
        track: advanced_track,
        position: position.max(0.0),
    };
    emit_playback_advanced(app, advanced_event);
    spawn_audio_worker_state_watcher(app.clone(), generation);
    eprintln!(
        "[playback] started source={} elapsed_ms={}",
        source_label,
        started_at.elapsed().as_millis()
    );
    Ok(snapshot)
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
