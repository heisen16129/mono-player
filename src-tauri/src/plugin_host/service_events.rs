use tauri::{Emitter, Manager};

pub(crate) fn emit<T: serde::Serialize>(
    app: &tauri::AppHandle,
    topic: &str,
    payload: T,
) -> tauri::Result<()> {
    emit_inner(app, topic, payload, false)
}

pub(crate) fn emit_seek_state<T: serde::Serialize>(app: &tauri::AppHandle, payload: T) -> tauri::Result<()> {
    emit_inner(app, "state", payload, true)
}

fn emit_inner<T: serde::Serialize>(app: &tauri::AppHandle, topic: &str, payload: T, force_clock: bool) -> tauri::Result<()> {
    let result = match topic {"state"=>app.emit("player://state", &payload),"queue"=>app.emit("player://queue", &payload),_=>Ok(())};
    if let Ok(value) = serde_json::to_value(payload) {
        if topic == "state" {
            let status = app.try_state::<super::playback_remote::player::PlayerState>().and_then(|state| {
                state.update_playback_status(value["isPlaying"].as_bool()?, value["currentPath"].is_string())
            });
            let clock = app.try_state::<super::playback_remote::player::PlayerState>().and_then(|state| {
                state.clock_signal.lock().ok()?.observe(&value, std::time::Instant::now(), force_clock)
            });
            if let Some(clock) = clock {
                super::playback_remote::emit(app, "clockChanged", &clock);
            }
            if let Some(status) = status {
                super::playback_remote::emit(app, "playbackStatusChanged", &serde_json::json!({ "status": status }));
            }
        }
        if topic == "queue" { super::playback_queue_service::emit(app); }
        if super::playback_remote::has_event(topic) { super::playback_remote::emit(app,topic,&value); }
    }
    result
}

pub(crate) fn emit_library(app: &tauri::AppHandle, topic: &str) -> tauri::Result<()> {
    if topic == super::favorite_host_service::CHANGED { super::favorite_host_service::emit_changed(app); }
    else if topic == super::playlist_host_service::CHANGED { super::playlist_host_service::emit_changed(app); }
    else { super::library_remote::emit(app, topic, &serde_json::Value::Null); }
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

