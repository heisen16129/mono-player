use crate::models::plugin_host::{ErrorCode, HostError, Result, Runtime};
use crate::plugin_host::{commands::HostState, gateway::Binding, remote::native::CallContext, repository};
use serde_json::{Value, json};

pub(super) const OPEN: &str = "openPackageRequested";

fn unavailable() -> HostError { HostError::new(ErrorCode::ServiceUnavailable, "Plugin page host is unavailable") }
fn denied() -> HostError { HostError::new(ErrorCode::PermissionDenied, "Plugin page request is not authorized") }
fn missing() -> HostError { HostError::new(ErrorCode::NotFound, "Plugin page was not found") }

fn emit_owned(state: &HostState, recipient: &Binding, topic: &str, data: &Value) -> Result<()> {
    let mut registry = state.remote_services.lock().map_err(|_| unavailable())?;
    let provider = registry.rust_provider_binding(super::ID, super::ID).ok_or_else(unavailable)?;
    let outcome = registry.emit_owned_rust(&provider, recipient, super::ID, topic, data)?;
    if outcome["delivered"].as_u64().unwrap_or_default() == 0 { return Err(unavailable()); }
    Ok(())
}

pub(super) fn call(state: &HostState, params: &Value, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    let caller = &context.access.consumer_binding;
    let package = {
        let catalog = state.catalog.lock().map_err(|_| unavailable())?;
        repository::get(catalog.as_ref().ok_or_else(unavailable)?, &caller.plugin_id)?.ok_or_else(denied)?
    };
    if package.revision != caller.revision ||
       !package.manifest.modules.iter().any(|m| m.id == context.access.consumer_module && m.runtime == Runtime::Node) {
        return Err(denied());
    }


    let page_id = params["pageId"].as_str().ok_or_else(missing)?;
    if !package.manifest.modules.iter().any(|m| m.id == page_id && m.runtime == Runtime::IsolatedWeb) {
        return Err(missing());
    }
    let targets = state.lifecycle.lock().map_err(|_| unavailable())?.snapshot().into_iter()
        .filter(|item| item.plugin_id == "mono.plugin-manager-ui")
        .map(|item| Binding { plugin_id: item.plugin_id, instance_id: item.instance_id, revision: item.revision })
        .collect::<Vec<_>>();
    let request = json!({"pluginId": caller.plugin_id, "revision": caller.revision, "pageId": page_id});
    for target in &targets {
        if emit_owned(state, target, OPEN, &request).is_ok() { return Ok(Value::Null); }
    }
    Err(unavailable())
}
