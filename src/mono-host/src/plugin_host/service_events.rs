

pub fn emit<T: serde::Serialize>(
    app: &crate::context::HostContext,
    topic: &str,
    payload: T,
) -> std::result::Result<(),String> {
    emit_inner(app, topic, payload, false)
}

pub fn emit_seek_state<T: serde::Serialize>(app: &crate::context::HostContext, payload: T) -> std::result::Result<(),String> {
    emit_inner(app, "state", payload, true)
}

fn emit_inner<T: serde::Serialize>(app: &crate::context::HostContext, topic: &str, payload: T, force_clock: bool) -> std::result::Result<(),String> {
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

pub fn emit_library(app: &crate::context::HostContext, topic: &str) -> std::result::Result<(),String> {
    if topic == super::favorite_host_service::CHANGED { super::favorite_host_service::emit_changed(app); }
    else if topic == super::playlist_host_service::CHANGED { super::playlist_host_service::emit_changed(app); }
    else { super::library_remote::emit(app, topic, &serde_json::Value::Null); }
    Ok(())
}

pub fn emit_download<T: serde::Serialize>(
    app: &crate::context::HostContext,
    event: &T,
) -> std::result::Result<(),String> {
    if let Ok(value) = serde_json::to_value(event) {
        super::downloads_remote::emit(app, &value);
    }
    Ok(())
}

