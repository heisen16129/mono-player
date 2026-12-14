use crate::models::plugin_host::time::MediaSeconds;
use crate::models::plugin_host::ErrorCode;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::Request;
use crate::models::plugin_host::Result;
use crate::plugin_host::commands::HostState;
use crate::plugin_host::requests::authorized;
use crate::plugin_host::playback_remote::audio::AudioWorkerState;
use crate::workers::protocol::methods;
use crate::workers::protocol::WorkerMessage;
use crate::workers::protocol::WorkerRequest;
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::Manager;

#[derive(Deserialize)]
#[serde(tag = "method", content = "params", deny_unknown_fields)]
enum Control {
    #[serde(rename = "playback.pause")]
    Pause { fade: bool },
    #[serde(rename = "playback.stop")]
    Stop { fade: bool },
    #[serde(rename = "playback.seek")]
    Seek { seconds: MediaSeconds },
    #[serde(rename = "playback.state")]
    State {},
    #[serde(rename = "playback.speed")]
    Speed { speed: f64 },
    #[serde(rename = "playback.isPlaying")]
    IsPlaying {},

}

fn unavailable() -> HostError {
    HostError::new(
        ErrorCode::ServiceUnavailable,
        "Audio control is unavailable",
    )
}

fn parse(request: &Request) -> Result<Control> {
    let control: Control =
        serde_json::from_value(json!({"method":request.method,"params":request.params}))
            .map_err(|_| HostError::invalid("Invalid playback parameters"))?;
    match &control {
        Control::Speed { speed } if !speed.is_finite() || !(0.5..=2.0).contains(speed) => {
            return Err(HostError::invalid("Speed must be between 0.5 and 2"))
        }
        _ => (),
    }
    Ok(control)
}

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let control = parse(request)?;
    let read = matches!(&control, Control::IsPlaying {}|Control::State {});
    let permission = if read {
        "playback.read"
    } else {
        "playback.control"
    };
    let is_playing=matches!(&control,Control::IsPlaying {});
    let publish_state = matches!(&control, Control::Pause { .. } | Control::Stop { .. } | Control::Seek { .. } | Control::Speed { .. });
    let (method, payload, position, stop) = match control {
        Control::IsPlaying {}=>(methods::PLAYER_STATE,json!({}),None,false),
        Control::State {}=>(methods::PLAYER_STATE,json!({}),None,false),
        Control::Pause { fade } => (methods::PLAYER_PAUSE, json!({"fade":fade}), None, false),
        Control::Stop { fade } => (methods::PLAYER_STOP, json!({"fade":fade}), None, true),
        Control::Seek { seconds } => {
            let seconds = f64::from(seconds);
            (
                methods::PLAYER_SEEK,
                json!({"seconds":seconds}),
                Some(seconds),
                false,
            )
        }
        Control::Speed { speed } => (
            methods::PLAYER_SET_SPEED,
            json!({"speed":speed}),
            None,
            false,
        ),

    };
    let host = app.try_state::<HostState>().ok_or_else(unavailable)?;
    let audio = app
        .try_state::<AudioWorkerState>()
        .ok_or_else(unavailable)?;
    authorized(&host.lifecycle, binding, permission, || context.check())?;
    // Wait for the audio pipe before taking the lifecycle lock. No command is
    // sent if this instance was stopped while waiting behind another request.
    let mut worker = audio.lock_worker().map_err(|_| {eprintln!("[playback] audio-control method={} phase=wait-worker failed",request.method);unavailable()})?;
    let worker_request = WorkerRequest {
        id: request.request_id.clone(),
        method: method.into(),
        payload,
    };
    let generation = authorized(&host.lifecycle, binding, permission, || {
        context.check()?;
        let generation = if stop || position.is_some() {
            Some(crate::plugin_host::playback_remote::player::control::generation(app, stop).map_err(|_| unavailable())?)
        } else {
            None
        };
        worker
            .send_request(&worker_request)
            .map_err(|_| {eprintln!("[playback] audio-control method={} phase=send failed",request.method);unavailable()})?;
        Ok(generation)
    })?;
    let response = worker
        .receive_response(&worker_request.id, |_| Ok(()))
        .map_err(|_| {eprintln!("[playback] audio-control method={} phase=receive failed",request.method);unavailable()});
    if stop && matches!(&response,Ok(WorkerMessage::Response{ok:true,..})){audio.confirm_provider_media(None).map_err(|_|unavailable())?;}
    // Keep worker commands ordered through the session update, so a later
    // seek cannot save its position before this one.
    let result = authorized(&host.lifecycle, binding, permission, || {
        context.check()?;
        let deferred = match response? {
            WorkerMessage::Response {
                ok: true, payload, ..
            } if read => {
                if is_playing{return payload.and_then(|value|value["isPlaying"].as_bool()).map(Value::Bool).ok_or_else(unavailable);}
                let mut payload = payload.ok_or_else(unavailable)?;
                if payload["currentPath"].is_null() {
                    if let Some(position) = crate::plugin_host::playback_remote::player::control::unloaded_position(app).map_err(|_| unavailable())? {
                        payload["position"] = json!(position);
                    }
                }
                return Ok(payload);
            }
            WorkerMessage::Response { ok: true, payload, .. } => {
                position.is_some() && payload.is_some_and(|value| value["deferred"] == true)
            }
            _ => return Err(unavailable()),
        };
        if let Some(generation) = generation {
            crate::plugin_host::playback_remote::player::control::commit(app, generation, position, stop, deferred)
                .map_err(|_| unavailable())?;
        }
        Ok(Value::Null)
    });
    drop(worker);
    if publish_state && result.is_ok() {
        if let Ok(mut snapshot) = audio.state() {
            snapshot.audio_frame = None;
            if snapshot.current_path.is_none() {
                if let Ok(Some(position)) = crate::plugin_host::playback_remote::player::control::unloaded_position(app) {
                    snapshot.position = position;
                }
            }
            if position.is_some() {
                let _ = crate::plugin_host::service_events::emit_seek_state(app, &snapshot);
            } else {
                let _ = crate::plugin_host::service_events::emit(app, "state", &snapshot);
            }
        }
    }
    result
}


