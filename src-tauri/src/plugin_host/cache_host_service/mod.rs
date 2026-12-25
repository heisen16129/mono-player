pub(crate) mod audio_cache;
pub(crate) mod directory;
pub(crate) mod files;
mod operations;

use super::{gateway::Binding, remote::native::Method, storage_files::SERVICE};
use serde_json::Value;
use tauri::Manager;

const CLEAR_PERMISSIONS: &[&str] = &["playback.cache.read", "playback.cache.clear"];
const LOCATION_PERMISSIONS: &[&str] = &["settings.write", "playback.cache.read"];
pub(super) const METHODS: &[(&str, &str, &[&str])] = &[
    ("cacheStatus", "cache.status", &["playback.cache.read"]),
    ("clearCache", "cache.clear", CLEAR_PERMISSIONS),
    ("getCacheDirectory", "cache.directory", &["playback.cache.read"]),
    ("setCacheDirectory", "cache.setDirectory", LOCATION_PERMISSIONS),
];

pub(super) fn implementation(app: &tauri::AppHandle, business: &'static str) -> Method {
    let app = app.clone();
    std::sync::Arc::new(move |params, context| {
        let request = crate::models::plugin_host::Request {
            api_version: 2,
            request_id: uuid::Uuid::new_v4().to_string(),
            method: business.into(),
            params,
        };
        let result = operations::dispatch(&app, &request, context)?;
        if matches!(business,"cache.clear"|"cache.setDirectory") { emit_changed(&app); }
        Ok(result)
    })
}

pub(super) fn watch_changes(app: &tauri::AppHandle, instance: Binding) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut revision = files::revision();
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            let Some(host) = app.try_state::<super::commands::HostState>() else { break; };
            if !host.lifecycle.lock().is_ok_and(|life| life.authorize(&instance.plugin_id, &instance.instance_id, None).is_ok()) {
                break;
            }
            let current = files::revision();
            if current != revision { revision = current; emit_changed(&app); }
        }
    });
}

pub(crate) fn emit_changed(app: &tauri::AppHandle) {
    let Some(host) = app.try_state::<super::commands::HostState>() else { return; };
    if let Ok(mut registry) = host.remote_services.lock() {
        let _ = registry.emit_latest_rust(SERVICE, SERVICE, "cacheChanged", &Value::Null);
    };
}
