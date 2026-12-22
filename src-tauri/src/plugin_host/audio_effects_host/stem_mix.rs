use crate::{
    models::plugin_host::{ErrorCode, HostError, Result},
    plugin_host::{
        playback_remote::audio::AudioWorkerState,
        remote::{access::Access, native::CallContext},
    },
    workers::protocol::{WorkerMessage, WorkerRequest},
};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

const PLUGIN: &str = "org.mono.stem-separation";
const TRACKS: [&str; 4] = ["drums", "bass", "other", "vocals"];
pub(super) const METHODS: [(&str, &str); 4] = [
    ("getStemMix", "playback.read"),
    ("loadStemMix", "playback.control"),
    ("setStemGains", "playback.control"),
    ("clearStemMix", "playback.control"),
];

fn unavailable(message: impl ToString) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, message.to_string())
}

fn send(app: &AppHandle, operation: &str, payload: Value) -> Result<Value> {
    let request = WorkerRequest {
        id: uuid::Uuid::new_v4().to_string(),
        method: format!("audio.stemMix.{operation}"),
        payload,
    };
    match app.state::<AudioWorkerState>().request(&request).map_err(unavailable)? {
        WorkerMessage::Response { ok: true, payload: Some(value), .. } => Ok(value),
        WorkerMessage::Response { error: Some(error), .. } => Err(unavailable(error)),
        _ => Err(unavailable("Stem mix worker did not return a state")),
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
        if context.access.consumer_binding.plugin_id != PLUGIN || context.access.consumer_module != "page" {
            return Err(HostError::new(ErrorCode::PermissionDenied, "Stem mix is restricted to its authorized page"));
        }
        self.retire_revoked(app)?;
        let operation = match method {
            "getStemMix" => "state",
            "loadStemMix" => {
                if params["tracks"] != json!(TRACKS) {
                    return Err(HostError::invalid("Invalid stem mix track order"));
                }
                params["root"] = json!(app.path().home_dir().map_err(unavailable)?.join(".mono/plugin-data").join(PLUGIN));
                "load"
            }
            "setStemGains" => "gains",
            "clearStemMix" => "clear",
            _ => return Err(HostError::invalid("Unknown stem mix method")),
        };
        let result = send(app, operation, params);
        if operation == "load" && result.is_ok() { self.owner = Some(context.access.clone()); }
        if operation == "clear" && result.is_ok() { self.owner = None; }
        if let Err(error) = context.check() {
            if operation == "load" && result.is_ok() && send(app, "clear", json!({})).is_ok() { self.owner = None; }
            let _ = self.retire_revoked(app);
            return Err(error);
        }
        result
    }
}
