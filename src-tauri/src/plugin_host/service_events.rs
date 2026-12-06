use tauri::{Emitter, Manager};

pub(crate) fn emit<T: serde::Serialize>(
    app: &tauri::AppHandle,
    topic: &str,
    payload: T,
) -> tauri::Result<()> {
    let result = match topic {"state"=>app.emit("player://state", &payload),"queue"=>app.emit("player://queue", &payload),_=>Ok(())};
    if let Ok(value) = serde_json::to_value(payload) {
        if topic == "state" {
            let status = app.try_state::<super::playback_remote::player::PlayerState>().and_then(|state| {
                state.update_playback_status(value["isPlaying"].as_bool()?, value["currentPath"].is_string())
            });
            if let Some(status) = status {
                super::playback_remote::emit(app, "playbackStatusChanged", &serde_json::json!({ "status": status }));
            }
        }
        if super::playback_remote::has_event(topic) { super::playback_remote::emit(app,topic,&value); }
    }
    result
}

pub(crate) fn emit_library(app: &tauri::AppHandle, topic: &str) -> tauri::Result<()> {
    super::library_remote::emit(app, topic);
    Ok(())
}

pub(crate) fn emit_scan_progress(app: &tauri::AppHandle) -> tauri::Result<()> {
    super::library_remote::emit(app, "scanProgress");
    Ok(())
}

pub(crate) fn emit_download<T: serde::Serialize>(
    app: &tauri::AppHandle,
    event: &T,
) -> tauri::Result<()> {
    if let Ok(value) = serde_json::to_value(event) {
        super::downloads_remote::emit(app, &value);
    }
    Ok(())
}

