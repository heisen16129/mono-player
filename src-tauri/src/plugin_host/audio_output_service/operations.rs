use crate::models::plugin_host::ErrorCode;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::Result;
use crate::plugin_host::commands::HostState;
use crate::plugin_host::requests::authorized;
use crate::plugin_host::remote::native::CallContext;
use crate::plugin_host::playback_remote::audio::AudioWorkerState;
use crate::workers::protocol::methods;
use crate::workers::protocol::WorkerMessage;
use crate::workers::protocol::WorkerRequest;
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Selection {
    #[serde(rename = "deviceId")]
    device_id: Option<String>,
}
fn unavailable() -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, "Audio output is unavailable")
}
fn business(error: impl ToString) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, error.to_string())
}
pub(super) fn dispatch(app: &AppHandle, name: &str, params: Value, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    let selection = if name == "selectDevice" {
        let value: Selection = serde_json::from_value(params).map_err(|_| HostError::invalid("Invalid output device parameters"))?;
        if value.device_id.as_ref().is_some_and(|id| id.len() > 1024 || id.chars().any(char::is_control)) {
            return Err(HostError::invalid("Invalid output device ID"));
        }
        Some(value)
    } else {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Empty {}
        serde_json::from_value::<Empty>(params).map_err(|_| HostError::invalid("Invalid output device parameters"))?;
        None
    };
    let (method, permission, payload) = match name {
        "listDevices" => (methods::PLAYER_OUTPUT_DEVICES, "playback.read", json!({})),
        "getState" => (methods::PLAYER_STATE, "playback.read", json!({})),
        "selectDevice" => (methods::PLAYER_SET_OUTPUT_DEVICE, "playback.control", json!({"deviceId":selection.as_ref().unwrap().device_id})),
        _ => return Err(HostError::invalid("Unknown audio output method")),
    };
    let host = app.try_state::<HostState>().ok_or_else(unavailable)?;
    let audio = app.try_state::<AudioWorkerState>().ok_or_else(unavailable)?;
    let binding = &context.access.consumer_binding;
    authorized(&host.lifecycle, binding, permission, || context.check())?;
    let mut worker = audio.lock_worker().map_err(business)?;
    let request = WorkerRequest { id: uuid::Uuid::new_v4().to_string(), method: method.into(), payload };
    authorized(&host.lifecycle, binding, permission, || {
        context.check()?;
        worker.send_request(&request).map_err(business)
    })?;
    let response = worker.receive_response(&request.id, |_| Ok(())).map_err(business);
    drop(worker);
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
    if name == "getState" {
        let settings = crate::plugin_host::settings_remote::persistence::read(app).map_err(business)?;
        value["selectedDeviceId"] = settings.and_then(|v|v["audioOutputDeviceId"].as_str().map(str::to_owned)).unwrap_or_default().into();
    }
    context.check()?;
    Ok(value)
}
