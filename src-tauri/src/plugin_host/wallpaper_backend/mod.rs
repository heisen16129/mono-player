pub(crate) mod platform;
#[cfg(windows)]
pub(crate) mod input;
use super::{gateway::Binding, lifecycle::Lifecycle, remote::{native::{Methods, Method}, registry::{Policies, Registry}}};
use crate::models::plugin_host::{HostError, Result};
use serde_json::{json, Value};
use tauri::Manager;

pub(crate) fn mount(app: &tauri::AppHandle, db: &impl super::repository::Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    let methods: Methods = [("mono.wallpaper-host-service".into(), ["wallpaper", "readWallpaperMode", "enableWallpaperMode", "disableWallpaperMode", "toggleWallpaperMode"].into_iter().map(|name| {
        let app = app.clone();
        let handler: Method = std::sync::Arc::new(move |params, context| {
            context.check()?;
            if name == "readWallpaperMode" { return Ok(Value::Bool(platform::active_plugin().is_some())); }
            let window = app.get_webview_window("main").ok_or_else(|| HostError::invalid("Main window unavailable"))?;
            let enabled = match name {
                "enableWallpaperMode" => Some(true),
                "disableWallpaperMode" => Some(false),
                "toggleWallpaperMode" => Some(!platform::builtin_active()),
                _ => params["enabled"].as_bool(),
            };
            let enabled = if name == "wallpaper" { enabled }
                else { enabled.filter(|value| *value != platform::builtin_active()) };
            context.check()?;
            platform::builtin_wallpaper(window, enabled)
        });
        (name.into(), handler)
    }).collect())].into();
    let policies: Policies = [("mono.wallpaper-host-service".into(), [
        ("wallpaper".into(), vec!["services.call".into(), "desktop.wallpaper.open".into()]),
        ("enableWallpaperMode".into(), vec!["services.call".into(), "desktop.wallpaper.open".into()]),
        ("disableWallpaperMode".into(), vec!["services.call".into(), "desktop.wallpaper.open".into()]),
        ("toggleWallpaperMode".into(), vec!["services.call".into(), "desktop.wallpaper.open".into()]),
        ("readWallpaperMode".into(), vec!["services.call".into(), "desktop.window.read".into()]),
    ].into())].into();
    let events: Policies = [("mono.wallpaper-host-service".into(), [("wallpaperChanged".into(), vec!["services.subscribe".into(), "desktop.window.read".into()])].into())].into();
    let mut contract: Value = serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/wallpaper-mode-remote.json")).expect("compiled wallpaper contract");
    if !cfg!(windows) {
        if let Some(methods) = contract["methods"].as_object_mut() {
            for method in methods.values_mut().filter_map(Value::as_object_mut) {
                method.remove("shortcut");
            }
        }
    }
    super::remote::builtin::mount(db, life, registry, include_bytes!("package.json"), &json!([contract]), &policies, &events, methods)
}

pub(crate) fn emit_wallpaper(app: &tauri::AppHandle, active: bool) {
    let Some(host) = app.try_state::<super::commands::HostState>() else { return; };
    if let Ok(mut registry) = host.remote_services.lock() {
        let _ = registry.emit_latest_rust("mono.wallpaper-host-service", "mono.wallpaper-host-service", "wallpaperChanged", &Value::Bool(active));
    };
}
