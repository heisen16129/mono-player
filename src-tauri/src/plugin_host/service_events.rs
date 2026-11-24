use tauri::Emitter;

pub(crate) fn emit<T: serde::Serialize>(
    app: &tauri::AppHandle,
    topic: &str,
    payload: T,
) -> tauri::Result<()> {
    if matches!(topic,"state"|"queue"){super::desktop_remote::emit_tray(app);}
    let result = match topic {"state"=>app.emit("player://state", &payload),"queue"=>app.emit("player://queue", &payload),_=>Ok(())};
    if let Ok(value) = serde_json::to_value(payload) {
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

