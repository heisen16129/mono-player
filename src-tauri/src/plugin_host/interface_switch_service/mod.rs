use crate::models::plugin_host::{ErrorCode, HostError, PackageSlotKind, PackageSlotView, Result, Runtime};
use serde_json::{Value, json};
use std::sync::Arc;
use tauri::Manager;
use super::{commands::HostState, gateway::Binding, lifecycle::Lifecycle, remote::{native::{CallContext, Method, Methods}, registry::{Policies, Registry}}, repository};

const ID: &str = "mono.interface-switch-host-service";
const EVENT: &str = "switchInterfaceRequested";
const RESTORE_EVENT: &str = "restoreDefaultRequested";

fn denied() -> HostError { HostError::new(ErrorCode::PermissionDenied, "Homepage switch requires the caller's confirmed card action") }
fn unavailable() -> HostError { HostError::new(ErrorCode::ServiceUnavailable, "Interface switch service unavailable") }

fn switch(app: &tauri::AppHandle, params: &Value, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    let slot_id = params["slotId"].as_str().ok_or_else(denied)?;
    let token = params["interactionId"].as_str().ok_or_else(denied)?;
    let caller = &context.access.consumer_binding;
    let state = app.state::<HostState>();
    let package = {
        let db = state.catalog.lock().map_err(|_| unavailable())?;
        repository::get(db.as_ref().ok_or_else(unavailable)?, &caller.plugin_id)?.ok_or_else(denied)?
    };
    if package.revision != caller.revision ||
        !package.manifest.modules.iter().any(|m| m.runtime == Runtime::Node && m.id == context.access.consumer_module) ||
        !package.manifest.modules.iter().any(|m| m.runtime == Runtime::IsolatedWeb && m.ui_slots.iter().any(|slot|
            slot.id == slot_id && slot.slot == "shell.home-layout" && slot.kind == PackageSlotKind::Keyed &&
            slot.key.as_deref() == Some("home") && slot.view == PackageSlotView::Page && slot.requires_background != Some(true))) {
        return Err(denied());
    }
    let click = state.plugin_actions.consume(caller, token, true)?;
    emit_to_content(&state, EVENT, &json!({"pluginId": caller.plugin_id, "revision": caller.revision, "slotId": slot_id}), Some(&click.recipient))
}

fn restore(app: &tauri::AppHandle, params: &Value, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    if context.access.consumer_binding.plugin_id != "mono.plugin-manager-ui" {
        return Err(HostError::new(ErrorCode::PermissionDenied, "Only Mono can restore its default homepage"));
    }
    let expected = params["expectedPluginId"].as_str().ok_or_else(denied)?;
    emit_to_content(&app.state::<HostState>(), RESTORE_EVENT, &json!({"expectedPluginId": expected}), None)
}

fn emit_to_content(state: &HostState, topic: &str, event: &Value, recipient: Option<&Binding>) -> Result<Value> {
    let targets = state.lifecycle.lock().map_err(|_| unavailable())?.snapshot().into_iter()
        .filter(|item| item.plugin_id == "mono.content" && recipient.is_none_or(|target|target.instance_id==item.instance_id && target.revision==item.revision))
        .map(|item| Binding { plugin_id: item.plugin_id, instance_id: item.instance_id, revision: item.revision })
        .collect::<Vec<_>>();
    let mut registry = state.remote_services.lock().map_err(|_| unavailable())?;
    let provider = registry.rust_provider_binding(ID, ID).ok_or_else(unavailable)?;
    for target in &targets {
        let result = registry.emit_owned_rust(&provider, target, ID, topic, event)?;
        if result["delivered"].as_u64().unwrap_or_default() > 0 { return Ok(Value::Null); }
    }
    Err(unavailable())
}

pub(crate) fn ensure(app: &tauri::AppHandle, db: &impl repository::Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    if let Some(binding) = registry.rust_provider_binding(ID, ID) {
        if life.authorize(&binding.plugin_id, &binding.instance_id, None).is_ok() { return Ok(binding); }
    }
    let owner = app.clone();
    let implementation: Method = Arc::new(move |params, context| switch(&owner, &params, context));
    let restore_owner = app.clone();
    let restore_impl: Method = Arc::new(move |params, context| restore(&restore_owner, &params, context));
    let name = "switchInterface";
    let restore_name = "restoreDefaultInterface";
    let methods: Methods = [(ID.into(), [(name.into(), implementation), (restore_name.into(), restore_impl)].into())].into();
    let policies: Policies = [(ID.into(), [name, restore_name].map(|method| (method.into(), vec!["services.call".into()])).into())].into();
    let events: Policies = [(ID.into(), [EVENT, RESTORE_EVENT].map(|event| (event.into(), vec!["services.subscribe".into()])).into())].into();
    let contract = json!([{"serviceId": ID, "version": "1.0.0", "methods": { (name): {
        "input": {"type": "object", "properties": {
            "slotId": {"type": "string", "minLength": 1, "maxLength": 128},
            "interactionId": {"type": "string", "minLength": 36, "maxLength": 36}
        }, "required": ["slotId", "interactionId"], "additionalProperties": false},
        "output": {"type": "null"}
    }, (restore_name): {
        "input": {"type": "object", "properties": {
            "expectedPluginId": {"type": "string", "minLength": 1, "maxLength": 128}
        }, "required": ["expectedPluginId"], "additionalProperties": false},
        "output": {"type": "null"}
    }}, "events": {(EVENT): {
        "type": "object", "properties": {
            "pluginId": {"type": "string"}, "revision": {"type": "string"}, "slotId": {"type": "string"}
        }, "required": ["pluginId", "revision", "slotId"], "additionalProperties": false
    }, (RESTORE_EVENT): {
        "type": "object", "properties": {"expectedPluginId": {"type": "string"}},
        "required": ["expectedPluginId"], "additionalProperties": false
    }}}]);
    super::remote::builtin::mount(db, life, registry, include_bytes!("manifest.json"), &contract, &policies, &events, methods)
}
