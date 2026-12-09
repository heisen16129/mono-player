use crate::{
    models::plugin_host::{HostError, Request, Result},
    plugin_host::{commands::HostState, gateway::Binding, node_runtime::remote_client, remote::consumer, requests::Deadline},
};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};
use tauri::{AppHandle, Manager};

pub(super) fn library(app: &AppHandle, method: &str, params: Value) -> std::result::Result<Value, String> {
    call(app, "mono.library-host-service", method, params).map_err(|error| error.message)
}

pub(super) fn call(app: &AppHandle, service: &str, method: &str, params: Value) -> Result<Value> {
    let state = app.state::<HostState>();
    let binding = {
        let life = state.lifecycle.lock().map_err(|_| HostError::invalid("CLI plugin lifecycle unavailable"))?;
        let instance = life.snapshot().into_iter().find(|item| item.plugin_id == "mono.cli")
            .ok_or_else(|| HostError::invalid("CLI command plugin unavailable"))?;
        Binding { plugin_id: instance.plugin_id, instance_id: instance.instance_id, revision: instance.revision }
    };
    let request = |method: &str, params| {
        let request = Request { api_version: 2, request_id: uuid::Uuid::new_v4().to_string(), method: method.into(), params };
        remote_client::dispatch_authorized(&state, &binding, "commands", &request,
            Deadline::after(Duration::from_secs(30)), Arc::new(|_| {}), |db, life| {
                if consumer::builtin_module(db, life, &binding)?.as_deref() != Some("commands") {
                    return Err(HostError::invalid("Invalid CLI plugin identity"));
                }
                Ok(())
            })
    };
    let resolved = request("services.resolve", json!({"serviceId":service}))?;
    let handle = resolved["handle"].as_str().ok_or_else(|| HostError::invalid("Service handle unavailable"))?;
    let result = request("services.call", json!({"handle":handle,"method":method,"params":params}));
    let released = request("services.release", json!({"handle":handle}));
    result.and_then(|value| released.map(|_| value))
}
