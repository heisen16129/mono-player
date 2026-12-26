use crate::models::plugin_host::ErrorCode;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::Result;
use crate::plugin_host::commands::HostState;
use crate::plugin_host::requests::authorized;
use crate::plugin_host::remote::native::CallContext;
use crate::plugin_host::playback_remote::{audio::AudioWorkerState, player::volume};
use crate::workers::protocol::methods;
use crate::workers::protocol::WorkerMessage;
use crate::workers::protocol::WorkerRequest;
use serde::Deserialize;
use serde_json::{json, Value};
use crate::context::HostContext as AppHandle;

static OUTPUT_SELECTION: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Selection {
    #[serde(rename = "deviceId")]
    device_id: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Volume { volume: f64 }

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Mute { muted: bool }

fn unavailable() -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, "Audio output is unavailable")
}
fn business(error: impl ToString) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, error.to_string())
}
pub(super) fn dispatch(app: &AppHandle, name: &str, params: Value, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    let _selection_guard = matches!(name, "selectDevice" | "nextDevice")
        .then(|| OUTPUT_SELECTION.lock().map_err(|_| unavailable())).transpose()?;
    let mut selection = if name == "selectDevice" {
        let value: Selection = serde_json::from_value(params.clone()).map_err(|_| HostError::invalid("Invalid output device parameters"))?;
        if value.device_id.as_ref().is_some_and(|id| id.len() > 1024 || id.chars().any(char::is_control)) {
            return Err(HostError::invalid("Invalid output device ID"));
        }
        Some(value)
    } else if matches!(name, "listDevices" | "getState" | "nextDevice") {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Empty {}
        serde_json::from_value::<Empty>(params.clone()).map_err(|_| HostError::invalid("Invalid output device parameters"))?;
        None
    } else { None };
    let host = app.try_state::<HostState>().ok_or_else(unavailable)?;
    let audio = app.try_state::<AudioWorkerState>().ok_or_else(unavailable)?;
    let binding = &context.access.consumer_binding;
    if name == "nextDevice" {
        let settings = crate::plugin_host::settings_remote::persistence::read(app)
            .map_err(business)?.unwrap_or_default();
        let current = settings["audioOutputDeviceId"].as_str().unwrap_or_default();
        let request = WorkerRequest {
            id: uuid::Uuid::new_v4().to_string(),
            method: methods::PLAYER_OUTPUT_DEVICES.into(),
            payload: json!({}),
        };
        let mut worker = audio.lock_worker().map_err(business)?;
        authorized(&host.lifecycle, binding, "playback.control", || {
            context.check()?;
            worker.send_request(&request).map_err(business)
        })?;
        let WorkerMessage::Response { ok: true, payload: Some(devices), .. } =
            worker.receive_response(&request.id, |_| Ok(())).map_err(business)?
        else { return Err(unavailable()); };
        let devices: Vec<super::devices::AudioOutputDevice> = serde_json::from_value(devices).map_err(business)?;
        let next = if current.is_empty() {
            devices.first()
        } else {
            devices.iter().position(|device| device.id == current)
                .and_then(|index| devices.get(index + 1))
        };
        selection = Some(Selection { device_id: next.map(|device| device.id.clone()) });
    }
    let _volume_write = matches!(name, "setVolume" | "volumeUp" | "volumeDown")
        .then(|| volume::WRITE_LOCK.lock().map_err(|_| unavailable())).transpose()?;
    let (method, permission, payload) = match name {
        "listDevices" => (methods::PLAYER_OUTPUT_DEVICES, "playback.read", json!({})),
        "getState" => (methods::PLAYER_STATE, "playback.read", json!({})),
        "selectDevice" | "nextDevice" => (methods::PLAYER_SET_OUTPUT_DEVICE, "playback.control", json!({"deviceId":selection.as_ref().unwrap().device_id})),
        "setVolume" => {
            let Volume { volume } = serde_json::from_value(params).map_err(|_| HostError::invalid("Invalid volume parameters"))?;
            if !volume.is_finite() || !(0.0..=1.0).contains(&volume) {
                return Err(HostError::invalid("Volume must be between 0 and 1"));
            }
            (methods::PLAYER_SET_VOLUME, "playback.control", json!({"volume":volume}))
        },
        "volumeUp" | "volumeDown" => {
            authorized(&host.lifecycle, binding, "playback.control", || context.check())?;
            let current = f64::from(audio.state().map_err(business)?.volume);
            let delta = if name == "volumeUp" { 0.05 } else { -0.05 };
            (methods::PLAYER_SET_VOLUME, "playback.control", json!({"volume": (current + delta).clamp(0.0, 1.0)}))
        },
        "setMuted" => {
            let Mute { muted } = serde_json::from_value(params).map_err(|_| HostError::invalid("Invalid mute parameters"))?;
            (methods::PLAYER_SET_MUTED, "playback.control", json!({"muted":muted}))
        },
        _ => return Err(HostError::invalid("Unknown audio output method")),
    };
    authorized(&host.lifecycle, binding, permission, || context.check())?;
    let requested_volume = payload["volume"].as_f64();
    let mut worker = audio.lock_worker().map_err(business)?;
    let request = WorkerRequest { id: uuid::Uuid::new_v4().to_string(), method: method.into(), payload };
    authorized(&host.lifecycle, binding, permission, || {
        context.check()?;
        worker.send_request(&request).map_err(business)
    })?;
    let response = worker.receive_response(&request.id, |_| Ok(())).map_err(business);
    drop(worker);
    if let Some(value) = requested_volume {
        if matches!(&response, Ok(WorkerMessage::Response { ok: true, .. })) {
            volume::save(app, value).map_err(business)?;
        }
    }
    let mut value = authorized(&host.lifecycle, binding, permission, || {
        context.check()?;
        match response? {
            WorkerMessage::Response { ok: true, payload, .. } => match name {
                "listDevices" => {
                    let devices: Vec<super::devices::AudioOutputDevice> = serde_json::from_value(payload.ok_or_else(unavailable)?).map_err(business)?;
                    serde_json::to_value(devices).map_err(business)
                },
                "getState" => payload.ok_or_else(unavailable),
                _ => Ok(Value::Null),
            },
            _ => Err(unavailable()),
        }
    })?;
    if let Some(selection) = selection {
        audio.remember_output(selection.device_id.clone()).map_err(business)?;
        crate::plugin_host::settings_remote::persistence::settings_patch(app, &json!({"audioOutputDeviceId":selection.device_id.as_deref().unwrap_or("")})).map_err(business)?;
        super::events::changed(app);
    }
    if matches!(name, "listDevices" | "getState") {
        let settings = crate::plugin_host::settings_remote::persistence::read(app).map_err(business)?;
        let selected = settings.and_then(|v| v["audioOutputDeviceId"].as_str().map(str::to_owned)).unwrap_or_default();
        if name == "listDevices" {
            value = json!({"devices": value, "selectedDeviceId": selected});
        } else {
            value["selectedDeviceId"] = selected.into();
        }
    }
    context.check()?;
    Ok(value)
}
