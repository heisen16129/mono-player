//! One registration and invocation surface for actions in host UI slots.
use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Manifest, Result, Runtime, RuntimeState};
use serde::Serialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::{Arc, Mutex}, time::{Duration, Instant}};
use tauri::Manager;
use super::{commands::HostState, gateway::Binding, lifecycle::Lifecycle,
    remote::{native::{CallContext, Method, Methods}, registry::{Policies, Registry}}, repository};

pub(crate) const SERVICE: &str = "mono.plugin-actions-host-service";
const CONTENT: &str = "mono.content";
const CHANGED: &str = "actionsChanged";

#[derive(Clone)]
pub(crate) struct Callback {
    pub(crate) module: String,
    pub(crate) service: String,
    pub(crate) method: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Action {
    plugin_id: String,
    revision: String,
    slot: String,
    id: String,
    label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    icon: Option<String>,
    order: u32,
    switch_interface: bool,
    #[serde(skip)]
    callback: Callback,
}

type ActionKey = (String, String, String);
type Actions = BTreeMap<ActionKey, (Binding, Action)>;

pub(crate) struct Interaction {
    owner: Binding,
    pub(crate) recipient: Binding,
    pub(crate) slot: String,
    pub(crate) action_id: String,
    switch_interface: bool,
    expires: Instant,
}

#[derive(Default)]
pub(crate) struct ActionRegistry {
    actions: Mutex<Actions>,
    gestures: Mutex<BTreeMap<String, Interaction>>,
}

fn same(left: &Binding, right: &Binding) -> bool {
    left.plugin_id == right.plugin_id && left.instance_id == right.instance_id && left.revision == right.revision
}
fn denied() -> HostError { HostError::new(ErrorCode::PermissionDenied, "Plugin action is not authorized") }
fn unavailable() -> HostError { HostError::new(ErrorCode::ServiceUnavailable, "Plugin action handler is unavailable") }
fn missing() -> HostError { HostError::new(ErrorCode::NotFound, "Plugin action was not found") }

impl ActionRegistry {
    fn issue(&self, owner: &Binding, recipient: &Binding, action: &Action) -> Result<String> {
        let now = Instant::now();
        let mut gestures = self.gestures.lock().map_err(|_| unavailable())?;
        gestures.retain(|_, value| value.expires > now);
        if gestures.len() >= 256 || gestures.values().filter(|value| same(&value.owner, owner)).count() >= 8 {
            return Err(HostError::new(ErrorCode::Conflict, "Too many plugin clicks are pending"));
        }
        let token = uuid::Uuid::new_v4().to_string();
        gestures.insert(token.clone(), Interaction { owner: owner.clone(), recipient: recipient.clone(),
            slot: action.slot.clone(), action_id: action.id.clone(), switch_interface: action.switch_interface,
            expires: now + Duration::from_secs(10) });
        Ok(token)
    }

    pub(crate) fn consume(&self, owner: &Binding, token: &str, switching: bool) -> Result<Interaction> {
        let mut gestures = self.gestures.lock().map_err(|_| unavailable())?;
        if !gestures.get(token).is_some_and(|value| same(&value.owner, owner)
            && value.expires > Instant::now() && value.switch_interface == switching) { return Err(denied()); }
        gestures.remove(token).ok_or_else(denied)
    }

    fn forget(&self, token: &str) {
        if let Ok(mut gestures) = self.gestures.lock() { gestures.remove(token); }
    }
}

fn callback_owner(manifest: &Manifest, callback: &Callback) -> bool {
    callback.service == format!("{}.ui-actions", manifest.id)
        && manifest.modules.iter().any(|module| module.id == callback.module && module.runtime == Runtime::Node
            && module.provides.iter().any(|service| service.service_id == callback.service && service.version == "1.0.0"))
}

fn slot_name(value: &str) -> bool {
    !value.is_empty() && value.len() <= 128 && !value.chars().any(|ch|ch.is_whitespace() || ch.is_control())
}

fn register(state: &HostState, params: &Value, context: &CallContext<'_>) -> Result<Value> {
    let owner = &context.access.consumer_binding;
    let slot = params["slot"].as_str().filter(|value|slot_name(value)).ok_or_else(||HostError::invalid("Invalid plugin action slot name"))?;
    let id = params["id"].as_str().filter(|value|super::manifest::valid_name(value)).ok_or_else(missing)?;
    let label = params["label"].as_str().map(str::trim).filter(|value|
        !value.is_empty() && value.chars().count() <= 128 && !value.chars().any(char::is_control)).ok_or_else(missing)?;
    let callback = Callback {
        module: context.access.consumer_module.clone(),
        service: params["handler"]["serviceId"].as_str().ok_or_else(denied)?.into(),
        method: params["handler"]["method"].as_str().filter(|method|
            method.as_bytes().first().is_some_and(u8::is_ascii_lowercase) && method.len() <= 64
            && method.bytes().all(|ch| ch.is_ascii_alphanumeric() || matches!(ch,b'_'|b'-'))
            && !matches!(*method,"constructor"|"prototype"|"then"|"toJSON")).ok_or_else(denied)?.into(),
    };
    let package = {
        let db = state.catalog.lock().map_err(|_| unavailable())?;
        repository::get(db.as_ref().ok_or_else(unavailable)?, &owner.plugin_id)?.ok_or_else(denied)?
    };
    if package.revision != owner.revision || package.desired != DesiredState::Enabled
        || package.data_version != package.manifest.data_version || !callback_owner(&package.manifest, &callback) {
        return Err(denied());
    }
    {
        let life = state.lifecycle.lock().map_err(|_| unavailable())?;
        let mut actions = state.plugin_actions.actions.lock().map_err(|_| unavailable())?;
        prune(&life,&mut actions);
        let key = (slot.into(),owner.plugin_id.clone(),id.into());
        if !actions.contains_key(&key) && (actions.len() >= 256
            || actions.values().filter(|(candidate,_)|same(candidate,owner)).count() >= 16) {
            return Err(HostError::new(ErrorCode::Conflict,"Too many registered plugin actions"));
        }
        if actions.get(&key).is_some_and(|(_,action)|action.callback.module != callback.module) {return Err(denied());}
        context.check()?;
        actions.insert(key,(owner.clone(),Action { plugin_id: owner.plugin_id.clone(),revision: owner.revision.clone(),
            slot: slot.into(),id: id.into(),label: label.into(),icon: params["icon"].as_str().map(str::to_owned),
            order: params["order"].as_u64().unwrap_or(100) as u32,
            switch_interface: params["purpose"].as_str()==Some("switch-interface"),callback }));
    }
    if let Ok(mut registry) = state.remote_services.lock() {
        let _ = registry.emit_latest_rust(SERVICE,SERVICE,CHANGED,&Value::Null);
    }
    Ok(Value::Null)
}

fn prune(life: &Lifecycle, actions: &mut Actions) {
    actions.retain(|_,(owner,_)|life.authorize(&owner.plugin_id,&owner.instance_id,None).is_ok_and(|instance|
        instance.revision==owner.revision && instance.host_owned));
}

fn list(state: &HostState) -> Result<Value> {
    let life = state.lifecycle.lock().map_err(|_|unavailable())?;
    let actions = {
        let mut actions = state.plugin_actions.actions.lock().map_err(|_|unavailable())?;
        prune(&life,&mut actions);
        actions.values().filter(|(owner,_)|life.authorize(&owner.plugin_id,&owner.instance_id,None).is_ok_and(|instance|
            instance.state==RuntimeState::Running)).cloned().collect::<Vec<_>>()
    };
    let registry = state.remote_services.lock().map_err(|_|unavailable())?;
    Ok(json!(actions.iter().filter(|(owner,action)|registry.action_handler_available(owner,&action.callback))
        .map(|(_,action)|action).collect::<Vec<_>>()))
}

fn invoke(state: &HostState, params: &Value, context: &CallContext<'_>) -> Result<Value> {
    let key = (params["slot"].as_str().ok_or_else(missing)?.into(),params["pluginId"].as_str().ok_or_else(missing)?.into(),
        params["actionId"].as_str().ok_or_else(missing)?.into());
    let (owner, action) = state.plugin_actions.actions.lock().map_err(|_| unavailable())?.get(&key).cloned().ok_or_else(missing)?;
    if params["revision"].as_str()!=Some(&action.revision) { return Err(missing()); }
    let token = state.plugin_actions.issue(&owner,&context.access.consumer_binding,&action)?;
    let result = (|| {
        let payload = json!({"interactionId": token});
        let access = {
            let life = state.lifecycle.lock().map_err(|_| unavailable())?;
            let registry = state.remote_services.lock().map_err(|_| unavailable())?;
            registry.capture_action_handler(&life, context.access, &owner, &action.callback, &payload)?
        };
        let request = uuid::Uuid::new_v4().to_string();
        let ticket = state.remote_calls.start(&context.access.consumer_binding, &context.access.consumer_module, &request, "plugin-action")?
            .inherit_cancellation(context.ticket);
        let output = super::remote::invoke::call(state, &access, payload, context.deadline, &ticket, &Default::default())?;
        context.check()?;
        Ok(output)
    })();
    state.plugin_actions.forget(&token);
    result
}

pub(crate) fn ensure(app: &tauri::AppHandle, db: &impl repository::Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    if let Some(binding) = registry.rust_provider_binding(SERVICE, SERVICE) {
        if life.authorize(&binding.plugin_id, &binding.instance_id, None).is_ok() { return Ok(binding); }
    }
    let methods: Methods = [(SERVICE.into(), ["registerAction","listActions","invokeAction"].into_iter().map(|name| {
        let app = app.clone();
        let operation: Method = Arc::new(move |params, context| {
            context.check()?;
            let state = app.state::<HostState>();
            if name=="registerAction" { return register(&state,&params,context); }
            if context.access.consumer_binding.plugin_id!=CONTENT { return Err(denied()); }
            if name=="listActions" {list(&state)} else {invoke(&state,&params,context)}
        });
        (name.into(),operation)
    }).collect())].into();
    let policy: Policies = [(SERVICE.into(), ["registerAction","listActions","invokeAction"].into_iter()
        .map(|name|(name.into(),vec!["services.call".into()])).collect())].into();
    let events: Policies = [(SERVICE.into(),[(CHANGED.into(),vec!["services.subscribe".into()])].into())].into();
    let contract = service_contract();
    super::remote::builtin::mount(db, life, registry, include_bytes!("manifest.json"), &contract, &policy, &events, methods)
}

fn service_contract() -> Value {
    let string = json!({"type":"string","minLength":1,"maxLength":128});
    let optional_icon = json!({"type":"string","enum":["speaker","plug","audio-lines"]});
    let order = json!({"type":"integer","minimum":0,"maximum":10000});
    let object = |properties: Value, required: &[&str]| json!({"type":"object","properties":properties,"required":required,"additionalProperties":false});
    json!([{"serviceId":SERVICE,"version":"1.0.0","methods":{
        "registerAction":{"input":object(json!({"slot":string,"id":string,"label":string,"order":order,"icon":optional_icon,
            "purpose":{"type":"string","enum":["switch-interface"]},
            "handler":object(json!({"serviceId":string,"method":{"type":"string","minLength":1,"maxLength":64}}),&["serviceId","method"])}),
            &["slot","id","label","handler"]),"output":{"type":"null"}},
        "listActions":{"input":object(json!({}),&[]),"output":{"type":"array","items":object(json!({
            "slot":string,"pluginId":string,"revision":string,"id":string,"label":string,"order":order,
            "icon":optional_icon,"switchInterface":{"type":"boolean"}
        }),&["slot","pluginId","revision","id","label","order","switchInterface"])}},
        "invokeAction":{"input":object(json!({"slot":string,"pluginId":string,"revision":string,"actionId":string}),
            &["slot","pluginId","revision","actionId"]),"output":{"type":"null"}}
    },"events":{(CHANGED):{"type":"null"}}}])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn existing_slot_names_are_data_not_a_fixed_list_of_surfaces() {
        for slot in ["plugins.card-actions","player.actions","library.folder-actions","navigation.account-actions"] {
            assert!(slot_name(slot));
        }
        for invalid in ["player actions","","\n","\t"] { assert!(!slot_name(invalid)); }
    }

    #[test]
    fn the_native_service_schema_can_load_and_accepts_an_existing_arbitrary_slot_name() {
        use crate::plugin_host::{manifest::{self,Trust},remote::contract};
        let manifest=manifest::parse(include_bytes!("manifest.json"),Trust::Builtin,env!("CARGO_PKG_VERSION")).unwrap();
        let contracts=contract::methods(&service_contract(),&manifest.modules[0].provides).unwrap();
        let methods=&contracts[SERVICE];
        assert!(methods["registerAction"].input.accepts(&json!({
            "slot":"library.folder-actions","id":"open","label":"Open",
            "handler":{"serviceId":"org.example.plugin.ui-actions","method":"openPage"}
        })));
        assert!(methods["listActions"].output.accepts(&json!([{
            "slot":"library.folder-actions","pluginId":"org.example.plugin","revision":"r1",
            "id":"open","label":"Open","order":100,"switchInterface":false
        }])));
    }

    #[test]
    fn interaction_is_bound_to_the_original_plugin_revision_window_and_purpose() {
        let registry = ActionRegistry::default();
        let plugin = Binding {plugin_id:"org.example.plugin".into(),instance_id:"one".into(),revision:"r1".into()};
        let ui = Binding {plugin_id:CONTENT.into(),instance_id:"window".into(),revision:"r2".into()};
        let action = Action {plugin_id:plugin.plugin_id.clone(),revision:plugin.revision.clone(),
            slot:"library.folder-actions".into(),id:"open".into(),label:"Open".into(),icon:None,order:1,
            switch_interface:false,callback:Callback{module:"service".into(),service:"org.example.plugin.ui-actions".into(),method:"openPage".into()}};
        let token = registry.issue(&plugin,&ui,&action).unwrap();
        assert!(registry.consume(&Binding{revision:"r3".into(),..plugin.clone()},&token,false).is_err());
        assert!(registry.consume(&plugin,&token,true).is_err());
        let accepted = registry.consume(&plugin,&token,false).unwrap();
        assert!(same(&accepted.recipient,&ui));
        assert_eq!(accepted.slot,"library.folder-actions");
        assert!(registry.consume(&plugin,&token,false).is_err());
    }
}
