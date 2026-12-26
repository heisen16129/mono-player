use crate::{
    models::plugin_host::{ErrorCode, HostError, Result},
    plugin_host::{
        playback_remote::audio::AudioWorkerState,
        remote::{access::Access, native::CallContext},
    },
    workers::protocol::{WorkerMessage, WorkerRequest},
};
use serde_json::{Value, json};
use crate::context::HostContext as AppHandle;

pub(super) const METHODS: [(&str, &str); 4] = [
    ("getMix", "playback.read"),
    ("loadMix", "playback.control"),
    ("setMixGains", "playback.control"),
    ("clearMix", "playback.control"),
];

fn unavailable(message: impl ToString) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, message.to_string())
}

fn send(app: &AppHandle, operation: &str, payload: Value) -> Result<Value> {
    let request = WorkerRequest {
        id: uuid::Uuid::new_v4().to_string(),
        method: format!("audio.trackMix.{operation}"),
        payload,
    };
    match app.state::<AudioWorkerState>().request(&request).map_err(unavailable)? {
        WorkerMessage::Response { ok: true, payload: Some(value), .. } => Ok(value),
        WorkerMessage::Response { error: Some(error), .. } => Err(unavailable(error)),
        _ => Err(unavailable("Track mix worker did not return a state")),
    }
}

#[derive(Default)]
pub(super) struct State {
    owner: Option<Access>,
}

impl State {
    pub(super) fn retire_revoked(&mut self, app: &AppHandle) -> Result<()> {
        if self.owner.as_ref().is_some_and(|access| access.check().is_err()) {
            send(app, "clear", json!({}))?;
            self.owner = None;
        }
        Ok(())
    }

    pub(super) fn call(&mut self, app: &AppHandle, method: &str, mut params: Value, context: &CallContext<'_>) -> Result<Value> {
        context.check()?;
        // The registry already enforces services.call + playback.read for state,
        // and audio.process + playback.control for mutations. Provider identity
        // is derived from the authenticated caller, never from client params.
        self.retire_revoked(app)?;
        let caller = &context.access.consumer_binding;
        let operation = match method {
            "getMix" => "state",
            "loadMix" => {
                crate::plugin_host::track_mix_format::Layout::parse(&params["tracks"], &params["format"]).map_err(HostError::invalid)?;
                params["root"] = json!(crate::paths::plugin_data(app.paths(), &caller.plugin_id).map_err(unavailable)?);
                params["provider"] = json!(&caller.plugin_id);
                params["providerInstance"] = json!(&caller.instance_id);
                "load"
            }
            "setMixGains" => "gains",
            "clearMix" => {
                params["provider"] = json!(&caller.plugin_id);
                params["providerInstance"] = json!(&caller.instance_id);
                "clear"
            },
            _ => return Err(HostError::invalid("Unknown track mix method")),
        };
        let result = send(app, operation, params);
        if operation == "load" && result.is_ok() { self.owner = Some(context.access.clone()); }
        if operation == "clear" && result.as_ref().is_ok_and(|state| state["cleared"] == true) { self.owner = None; }
        if let Err(error) = context.check() {
            if operation == "load" && result.is_ok() && send(app, "clear", json!({})).is_ok() { self.owner = None; }
            let _ = self.retire_revoked(app);
            return Err(error);
        }
        result
    }
}
