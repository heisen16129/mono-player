pub(crate) mod platform;
#[cfg(windows)]
pub(crate) mod input;
use super::{gateway::Binding, lifecycle::Lifecycle, remote::{native::{Methods, Method}, registry::{Policies, Registry}}};
use crate::models::plugin_host::{HostError, Result};
use serde_json::{json, Value};
use tauri::Manager;

pub(crate) fn mount(app: &tauri::AppHandle, db: &impl super::repository::Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    let methods: Methods = [("mono.wallpaper-host-service".into(), ["wallpaper", "readWallpaperMode"].into_iter().map(|name| {
        let app = app.clone();
        let handler: Method = std::sync::Arc::new(move |params, context| {
            context.check()?;
            if name == "readWallpaperMode" { return Ok(Value::Bool(platform::active_plugin().is_some())); }
            let window = app.get_webview_window("main").ok_or_else(|| HostError::invalid("Main window unavailable"))?;
            platform::builtin_wallpaper(window, params["enabled"].as_bool())
        });
        (name.into(), handler)
    }).collect())].into();
    let policies: Policies = [("mono.wallpaper-host-service".into(), [
        ("wallpaper".into(), vec!["services.call".into(), "desktop.wallpaper.open".into()]),
        ("readWallpaperMode".into(), vec!["services.call".into(), "desktop.window.read".into()]),
    ].into())].into();
    let events: Policies = [("mono.wallpaper-host-service".into(), [("wallpaperChanged".into(), vec!["services.subscribe".into(), "desktop.window.read".into()])].into())].into();
    let contract: Value = serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/wallpaper-mode-remote.json")).expect("compiled wallpaper contract");
    super::remote::builtin::mount(db, life, registry, include_bytes!("manifest.json"), &json!([contract]), &policies, &events, methods)
}

pub(crate) fn emit_wallpaper(app: &tauri::AppHandle, active: bool) {
    let Some(host) = app.try_state::<super::commands::HostState>() else { return; };
    if let Ok(mut registry) = host.remote_services.lock() {
        let _ = registry.emit_latest_rust("mono.wallpaper-host-service", "mono.wallpaper-host-service", "wallpaperChanged", &Value::Bool(active));
    };
}
