use super::{cache::*, normalize_cache_dir_path, PlayerState};
use serde_json::Value;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub(crate) fn changed(previous: &Value, next: &Value) -> bool {
    previous["audioCacheDir"] != next["audioCacheDir"]
        || previous["audioCacheMaxMb"] != next["audioCacheMaxMb"]
}

pub(crate) fn apply(app: &AppHandle, settings: &Value, publish_change: bool) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    let directory = settings["audioCacheDir"].as_str().unwrap_or_default().trim();
    let next = if directory.is_empty() { state.default_cache_dir.clone() }
        else { PathBuf::from(normalize_cache_dir_path(directory)) };
    crate::plugin_host::storage_files::local::create_dir_all(&next).map_err(|e| e.to_string())?;
    {
        let mut current = state.cache_dir.lock().map_err(|e| e.to_string())?;
        if *current != next {
            app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>()
                .set_cache_dir(online_audio_cache_dir(&next))?;
            *current = next.clone();
        }
    }
    let max_bytes = settings["audioCacheMaxMb"].as_u64().ok_or("Invalid cache limit")? * 1024 * 1024;
    prune_cache_files(&next, &active_cache_paths(), max_bytes);
    if publish_change { let _ = crate::plugin_host::service_events::emit(&app,"cacheChanged", ()); }
    Ok(())
}

pub(crate) fn initialize(app: &AppHandle) -> Result<(), String> {
    let settings = crate::plugin_host::settings_remote::persistence::read(app)
        .map_err(|e| e.to_string())?.unwrap_or_default();
    apply(app, &settings, false)
}


