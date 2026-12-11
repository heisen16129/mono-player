pub(crate) mod audio_cache;
pub(crate) mod directory;
pub(crate) mod files;
mod operations;

use super::{gateway::Binding, remote::native::Method, storage_files::SERVICE};
use serde_json::Value;
use tauri::Manager;

const CLEAR_PERMISSIONS: &[&str] = &["playback.cache.read", "playback.cache.clear"];
pub(super) const METHODS: &[(&str, &str, &[&str])] = &[
    ("cacheStatus", "cache.status", &["playback.cache.read"]),
    ("clearCache", "cache.clear", CLEAR_PERMISSIONS),
    ("getCacheDirectory", "cache.directory", &["playback.cache.read"]),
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
        if business == "cache.clear" { emit_changed(&app); }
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

#[cfg(test)]
#[test]
fn storage_settings_grants_match_cache_service_methods() {
    let manifest: Value = serde_json::from_slice(include_bytes!(
        "../../../../src/plugins/storage-cache-settings/manifest.json"
    )).unwrap();
    let grants = manifest["permissions"].as_array().unwrap();
    for (method, _, permissions) in METHODS {
        for permission in std::iter::once("services.call").chain(permissions.iter().copied()) {
            assert!(grants.iter().any(|grant| grant.as_str() == Some(permission)),
                "storage settings lacks {permission} for {method}");
        }
    }
}

#[cfg(test)]
#[test]
fn cache_root_is_read_only_and_legacy_settings_cannot_redirect_it() {
    let contract: Value = serde_json::from_slice(include_bytes!(
        "../../../../packages/plugin-contracts/src/storage-files-remote.json"
    )).unwrap();
    assert!(contract["methods"].get("getCacheDirectory").is_some());
    assert!(contract["methods"].get("setCacheDirectory").is_none());
    assert!(!METHODS.iter().any(|(_, operation, _)| *operation == "cache.directory.set"));
    let settings = super::settings_remote::normalize::normalize(serde_json::json!({
        "audioCacheDir": "D:/old-cache", "audioCacheMaxMb": 256
    }));
    assert!(settings.get("audioCacheDir").is_none());
    assert_eq!(settings["audioCacheMaxMb"], 256);
}
