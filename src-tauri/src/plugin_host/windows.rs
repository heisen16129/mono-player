use super::{builtins::BuiltinScope, commands::HostState, lifecycle::Lifecycle};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use tauri::Manager;

pub(crate) const TRAY_PLUGIN:&str="mono.tray-menu";

pub(crate) const DESKTOP_PLUGIN: &str = "mono.desktop-lyrics";

pub(crate) fn bootstrap(label: &str, scope: BuiltinScope) -> Result<()> {
    if matches!(scope, BuiltinScope::Desktop) {
        if label == "desktop-lyrics" { return Ok(()); }
    } else if label == "main" || (label=="tray-menu" && matches!(scope,BuiltinScope::Tray)) {
        return Ok(());
    }
    Err(HostError::new(
        ErrorCode::PermissionDenied,
        "Window cannot activate this builtin scope",
    ))
}

pub(crate) fn instance(label: &str, plugin_id: &str) -> Result<()> {
    if label == "main" || (label == "desktop-lyrics" && plugin_id == DESKTOP_PLUGIN) || (label=="tray-menu" && plugin_id==TRAY_PLUGIN) {
        return Ok(());
    }
    Err(HostError::new(
        ErrorCode::PermissionDenied,
        "Window does not own this builtin instance",
    ))
}

pub(crate) fn page_instance(state: &HostState, label: &str, plugin_id: &str, instance_id: &str) -> Result<()> {
    let lifecycle = state.lifecycle.lock().map_err(|_| HostError::new(ErrorCode::Internal, "Host state unavailable"))?;
    if let Some(item) = lifecycle.instance(instance_id) {
        if item.owner.is_some() {
            return Err(HostError::new(ErrorCode::PermissionDenied, "Instance belongs to a browser page"));
        }
        if item.plugin_id == DESKTOP_PLUGIN && item.desktop_window != (label == "desktop-lyrics") {
            return Err(HostError::new(ErrorCode::PermissionDenied, "Window does not own this desktop lyrics instance"));
        }
    }
    drop(lifecycle);
    if instance(label, plugin_id).is_ok() { return Ok(()); }
    if matches!(label, "desktop-lyrics" | "lyrics-wallpaper") && state.pages.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Page resources unavailable"))?.owns_window(label,plugin_id,instance_id) {
        return Ok(());
    }
    instance(label,plugin_id)
}

pub(crate) fn handle_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    if !matches!(window.label(),"desktop-lyrics" | "lyrics-wallpaper" | "main" | "tray-menu") || !matches!(event, tauri::WindowEvent::Destroyed) {
        return;
    }
    let Some(state) = window.app_handle().try_state::<HostState>() else {
        return;
    };
    let Ok(mut lifecycle) = state.lifecycle.lock() else {
        return;
    };
    let preserved = if let Ok(mut pages) = state.pages.lock() {
        let _ = pages.reset_window(&mut lifecycle,window.label());
        pages.instance_ids()
    } else { return; };
    let _ = retire_window_preserving(&mut lifecycle,window.label(),&preserved);
}

// A destroyed JavaScript realm cannot finish Cordis cleanup or acknowledge
// stopping. Retire only its native instances; the other window stays active.

fn retire_window_preserving(lifecycle:&mut Lifecycle,label:&str,preserved:&[String]) -> Result<()> {
    for instance in lifecycle.snapshot() {
        if instance.host_owned || instance.owner.is_some() || preserved.contains(&instance.instance_id) { continue; }
        let owned = match label {
            "main" => !instance.desktop_window && instance.plugin_id != TRAY_PLUGIN,
            "tray-menu" => instance.plugin_id == TRAY_PLUGIN,
            "desktop-lyrics" => instance.plugin_id == DESKTOP_PLUGIN && instance.desktop_window,
            _ => false,
        };
        if !owned { continue; }
        lifecycle.request_stop(&instance.plugin_id,&instance.instance_id)?;
        lifecycle.stopped(&instance.plugin_id,&instance.instance_id)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_lyrics_and_main_settings_instances_retire_independently() {
        for label in ["main", "desktop-lyrics"] {
            let mut lifecycle = Lifecycle::default();
            let revision = "a".repeat(64);
            let settings = lifecycle.start(DESKTOP_PLUGIN, &revision, Default::default()).unwrap();
            let window = lifecycle.start_desktop_window(DESKTOP_PLUGIN, &revision, Default::default()).unwrap();
            lifecycle.ready(DESKTOP_PLUGIN, &settings.instance_id).unwrap();
            lifecycle.ready(DESKTOP_PLUGIN, &window.instance_id).unwrap();

            retire_window_preserving(&mut lifecycle, label, &[]).unwrap();
            let (retired, remaining) = if label == "main" { (settings, window) } else { (window, settings) };
            assert!(lifecycle.authorize(DESKTOP_PLUGIN, &retired.instance_id, None).is_err());
            assert!(lifecycle.authorize(DESKTOP_PLUGIN, &remaining.instance_id, None).is_ok());
        }
    }
}
