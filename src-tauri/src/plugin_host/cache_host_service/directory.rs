use super::files::*;
use crate::plugin_host::playback_remote::player::{normalize_cache_dir_path, PlayerState};
use serde_json::Value;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub(crate) fn changed(previous: &Value, next: &Value) -> bool {
    previous["audioCacheDir"] != next["audioCacheDir"]
        || previous["audioCacheMaxMb"] != next["audioCacheMaxMb"]
}

fn configure(app: &AppHandle, settings: &Value) -> Result<(PathBuf, u64, u64), String> {
    let state = app.state::<PlayerState>();
    let mut revision = state.cache_cleanup_revision.lock().map_err(|error| error.to_string())?;
    let max_bytes = settings["audioCacheMaxMb"].as_u64().ok_or("Invalid cache limit")? * 1024 * 1024;
    let directory = settings["audioCacheDir"].as_str().unwrap_or_default().trim();
    let next = if directory.is_empty() { state.default_cache_dir().to_path_buf() }
        else { PathBuf::from(normalize_cache_dir_path(directory)) };
    crate::plugin_host::storage_files::local::create_dir_all(&next).map_err(|error| error.to_string())?;
    let mut current = state.cache_dir.lock().map_err(|error| error.to_string())?;
    if *current != next {
        app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>()
            .set_cache_dir(online_audio_cache_dir(&next))?;
        *current = next.clone();
    }
    *revision = revision.wrapping_add(1);
    Ok((next, max_bytes, *revision))
}

fn cleanup(app: &AppHandle, path: PathBuf, limit: u64, revision: u64) {
    let cleanup_revision = app.state::<PlayerState>().cache_cleanup_revision.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(current) = cleanup_revision.lock() {
            if *current == revision { prune_cache_files(&path, &[], limit); }
        }
    });
}

pub(crate) struct PendingDirectory {
    app: AppHandle,
    previous: Value,
    next: Option<(PathBuf, u64, u64)>,
}

impl PendingDirectory {
    pub(crate) fn apply(app: &AppHandle, previous: Value, next: &Value) -> Result<Self, String> {
        let configured = configure(app, next)?;
        Ok(Self { app: app.clone(), previous, next: Some(configured) })
    }

    pub(crate) fn commit(&mut self) {
        if let Some((path, limit, revision)) = self.next.take() {
            cleanup(&self.app, path, limit, revision);
            super::emit_changed(&self.app);
        }
    }
}

impl Drop for PendingDirectory {
    fn drop(&mut self) {
        if self.next.is_some() {
            if let Err(error) = configure(&self.app, &self.previous) {
                eprintln!("[cache] unable to restore previous directory: {error}");
            }
        }
    }
}

pub(crate) fn initialize(app: &AppHandle) -> Result<(), String> {
    let settings = crate::plugin_host::settings_remote::persistence::read(app)?.unwrap_or_default();
    let (path, limit, revision) = configure(app, &settings)?;
    cleanup(app, path, limit, revision);
    Ok(())
}

pub(super) fn dispatch(
    app: &AppHandle,
    request: &crate::models::plugin_host::Request,
    context: &crate::plugin_host::remote::native::CallContext<'_>,
) -> crate::models::plugin_host::Result<Value> {
    use crate::models::plugin_host::{ErrorCode, HostError};
    use crate::plugin_host::{commands::HostState, requests::authorized_all};
    let host = app.state::<HostState>();
    let write = request.method == "cache.directory.set";
    let permission: &[&str] = if write { &["playback.cache.read", "settings.write"] } else { &["playback.cache.read"] };
    let check = || authorized_all(&host.lifecycle, &context.access.consumer_binding, permission, || context.check());
    let fail = |message| HostError::new(ErrorCode::ServiceUnavailable, message);
    check()?;
    let state = app.state::<PlayerState>();
    if write {
        let path = request.params["path"].as_str().ok_or_else(|| HostError::invalid("Invalid cache directory"))?;
        let path = normalize_cache_dir_path(path.trim());
        if !path.is_empty() && !std::path::Path::new(&path).is_absolute() {
            return Err(HostError::invalid("Cache directory must be absolute"));
        }
        crate::plugin_host::settings_remote::persistence::settings_patch(app, &serde_json::json!({"audioCacheDir":path})).map_err(fail)?;
    }
    check()?;
    Ok(serde_json::json!({
        "path": state.cache_dir().map_err(fail)?.to_string_lossy(),
        "defaultPath": state.default_cache_dir().to_string_lossy(),
        "systemTempPath": system_temp_cache_dir().to_string_lossy()
    }))
}
