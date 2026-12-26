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


#[derive(Deserialize)]
#[serde(tag = "method", content = "params", deny_unknown_fields)]
enum Control {
    #[serde(rename = "playback.pause")]
    Pause {},
    #[serde(rename = "playback.stop")]
    Stop { fade: bool },
    #[serde(rename = "playback.seek")]
    Seek { seconds: MediaSeconds },
    #[serde(rename = "playback.seek.forward")]
    SeekForward {},
    #[serde(rename = "playback.seek.backward")]
    SeekBackward {},
    #[serde(rename = "playback.state")]
    State {},
    #[serde(rename = "playback.speed")]
    Speed { speed: f64 },
    #[serde(rename = "playback.speed.up")]
    SpeedUp {},
    #[serde(rename = "playback.speed.down")]
    SpeedDown {},
    #[serde(rename = "playback.speed.toggle")]
    SpeedToggle {},
    #[serde(rename = "playback.speed.reset")]
    SpeedReset {},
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
        Control::Speed { speed } if !speed.is_finite() || !(0.25..=2.0).contains(speed) => {
            return Err(HostError::invalid("Speed must be between 0.25 and 2"))
        }
        _ => (),
    }
    Ok(control)
}

pub fn dispatch(app:&crate::context::HostContext,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let control = parse(request)?;
    let read = matches!(&control, Control::IsPlaying {}|Control::State {});
    let permission = if read {
        "playback.read"
    } else {
        "playback.control"
    };
    let is_playing=matches!(&control,Control::IsPlaying {});
    let speed_action = match &control {
        Control::SpeedUp {} => Some("up"),
        Control::SpeedDown {} => Some("down"),
        Control::SpeedToggle {} => Some("up"),
        Control::SpeedReset {} => Some("reset"),
        _ => None,
    };
    let seek_offset = match &control {
        Control::SeekForward {} => Some(5.0),
        Control::SeekBackward {} => Some(-5.0),
        _ => None,
    };
    let publish_state = seek_offset.is_some() || speed_action.is_some() || matches!(&control, Control::Pause { .. } | Control::Stop { .. } | Control::Seek { .. } | Control::Speed { .. });
    let (method, mut payload, mut position, stop) = match control {
        Control::IsPlaying {}=>(methods::PLAYER_STATE,json!({}),None,false),
        Control::State {}=>(methods::PLAYER_STATE,json!({}),None,false),
        Control::Pause {} => {
            let fade = super::super::behavior::read(app)?["fadePlayback"].as_bool().unwrap_or(false);
            (methods::PLAYER_PAUSE, json!({"fade":fade}), None, false)
        },
        Control::Stop { fade } => (methods::PLAYER_STOP, json!({"fade":fade}), None, true),
        Control::SeekForward {} | Control::SeekBackward {} =>
            (methods::PLAYER_SEEK, Value::Null, None, false),
        Control::Seek { seconds } => {
            let seconds = f64::from(seconds);
            (
                methods::PLAYER_SEEK,
                json!({"seconds":seconds}),
                Some(seconds),
                false,
            )
        }
        Control::SpeedUp {} | Control::SpeedDown {} | Control::SpeedToggle {} | Control::SpeedReset {} =>
            (methods::PLAYER_SET_SPEED, Value::Null, None, false),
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
    let read_worker_state = |worker: &mut crate::workers::manager::WorkerProcess| {
        let request = WorkerRequest {
            id: uuid::Uuid::new_v4().to_string(),
            method: methods::PLAYER_STATE.into(),
            payload: json!({}),
        };
        authorized(&host.lifecycle, binding, permission, || {
            context.check()?;
            worker.send_request(&request).map_err(|_| unavailable())
        })?;
        match worker.receive_response(&request.id, |_| Ok(())).map_err(|_| unavailable())? {
            WorkerMessage::Response { ok: true, payload: Some(state), .. } => Ok(state),
            _ => Err(unavailable()),
        }
    };
    if let Some(offset) = seek_offset {
        let state = read_worker_state(&mut worker)?;
        let current = state["position"].as_f64().ok_or_else(unavailable)?;
        let mut target = (current + offset).max(0.0);
        if let Some(duration) = state["duration"].as_f64().filter(|value| *value >= 0.0) {
            target = target.min(duration);
        }
        position = Some(target);
        payload = json!({"seconds": target});
    }
    if let Some(action) = speed_action {
        let current = if action == "reset" {
            1.0
        } else {
            read_worker_state(&mut worker)?["speed"].as_f64().ok_or_else(unavailable)?
        };
        let speed = match action {
            "up" => if current >= 2.0 { 0.25 } else { ((current * 4.0).floor() + 1.0) / 4.0 },
            "down" => if current <= 0.25 { 2.0 } else { ((current * 4.0).ceil() - 1.0) / 4.0 },
            _ => 1.0,
        };
        payload = json!({"speed":speed});
    }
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
                .map_err(|error| if error.code()==&ErrorCode::Cancelled{error.into_host()}else{unavailable()})?;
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


