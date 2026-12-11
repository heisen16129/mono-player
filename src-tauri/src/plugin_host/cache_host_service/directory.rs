use super::files::prune_cache_files;
use crate::plugin_host::playback_remote::player::PlayerState;
use serde_json::Value;
use tauri::{AppHandle, Manager};

pub(crate) fn initialize(app: &AppHandle) -> Result<(), String> {
    let settings = crate::plugin_host::settings_remote::persistence::read(app)?.unwrap_or_default();
    let path = app.state::<PlayerState>().cache_dir();
    crate::plugin_host::storage_files::local::create_dir_all(&path).map_err(|error| error.to_string())?;
    schedule_cleanup(app, &settings)
}

pub(crate) fn schedule_cleanup(app: &AppHandle, settings: &Value) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    let limit = settings["audioCacheMaxMb"].as_u64().ok_or("Invalid cache limit")? * 1024 * 1024;
    let path = state.cache_dir();
    let cleanup_revision = state.cache_cleanup_revision.clone();
    let revision = {
        let mut current = cleanup_revision.lock().map_err(|error| error.to_string())?;
        *current = current.wrapping_add(1);
        *current
    };
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(current) = cleanup_revision.lock() {
            if *current == revision { prune_cache_files(&path, &[], limit); }
        }
    });
    Ok(())
}
