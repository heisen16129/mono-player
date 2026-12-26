//! One registration and invocation surface for actions in host UI slots.
use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Manifest, Result, Runtime, RuntimeState};
use serde::Serialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::{Arc, Mutex}, time::{Duration, Instant}};

use super::{CoreState, gateway::Binding, lifecycle::Lifecycle,
    remote::{native::{CallContext, Method, Methods}, registry::{Policies, Registry}}, repository};

mod method_contributions;
pub const SERVICE: &str = "mono.plugin-actions-host-service";
const CONTENT: &str = "mono.content";
const CHANGED: &str = "actionsChanged";

#[derive(Clone)]
pub struct Callback {
    pub module: String,
    pub service: String,
    pub method: String,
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
    method_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    method_label_en: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    icon: Option<String>,
    order: u32,
    switch_interface: bool,
    #[serde(skip)]
    callback: Callback,
}

type ActionKey = (String, String, String);
type Actions = BTreeMap<ActionKey, (Binding, Action)>;

pub struct Interaction {
    owner: Binding,
    pub recipient: Binding,
    pub slot: String,
    pub action_id: String,
    switch_interface: bool,
    expires: Instant,
}

#[derive(Default)]
pub struct ActionRegistry {
    actions: Mutex<Actions>,
    gestures: Mutex<BTreeMap<String, Interaction>>,
    methods: method_contributions::Directory,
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

    pub fn consume(&self, owner: &Binding, token: &str, switching: bool) -> Result<Interaction> {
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
        && manifest.modules.iter().any(|module| module.id == callback.module && module.runtime == Runtime::HostJs
            && module.provides.iter().any(|service| service.service_id == callback.service && service.version == "1.0.0"))
}

fn slot_name(value: &str) -> bool {
    !value.is_empty() && value.len() <= 128 && !value.chars().any(|ch|ch.is_whitespace() || ch.is_control())
}

fn register(state: &CoreState, params: &Value, context: &CallContext<'_>) -> Result<Value> {
    let owner = &context.access.consumer_binding;
    let slot = params["slot"].as_str().filter(|value|slot_name(value)).ok_or_else(||HostError::invalid("Invalid plugin action slot name"))?;
    let id = params["id"].as_str().filter(|value|super::manifest::valid_name(value)).ok_or_else(missing)?;
    let label = params["label"].as_str().map(str::trim).filter(|value|
        !value.is_empty() && value.chars().count() <= 128 && !value.chars().any(char::is_control)).ok_or_else(missing)?;
    let method_label = |key: &str| params.get(key).map(|value| {
        value.as_str().map(str::trim).filter(|text| !text.is_empty() && text.chars().count() <= 128
            && !text.chars().any(char::is_control)).map(str::to_owned)
            .ok_or_else(|| HostError::invalid("Invalid action method label"))
    }).transpose();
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
            slot: slot.into(),id: id.into(),label: label.into(),method_label:method_label("methodLabel")?,method_label_en:method_label("methodLabelEn")?,icon: params["icon"].as_str().map(str::to_owned),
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

fn list(state: &CoreState) -> Result<Value> {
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

fn invoke(state: &CoreState, params: &Value, context: &CallContext<'_>) -> Result<Value> {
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

pub fn ensure(state: &Arc<CoreState>, db: &impl repository::Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    if let Some(binding) = registry.rust_provider_binding(SERVICE, SERVICE) {
        if life.authorize(&binding.plugin_id, &binding.instance_id, None).is_ok() { return Ok(binding); }
    }
    let methods: Methods = [(SERVICE.into(), ["registerAction","listActions","invokeAction","listDeclaredActions","invokeDeclaredAction","registerMethodContribution","unregisterMethodContribution","listMethodContributions","invokeMethodContribution"].into_iter().map(|name| {
        let state=Arc::downgrade(state);
        let operation: Method = Arc::new(move |params, context| {
            context.check()?;
            let state=state.upgrade().ok_or_else(unavailable)?;
            if matches!(name,"registerMethodContribution"|"unregisterMethodContribution"|"listMethodContributions"|"invokeMethodContribution") {return state.plugin_actions.methods.dispatch(&state,name,&params,context);}
            if name=="registerAction" { return register(&state,&params,context); }
            // Only the authenticated recipient of a declared UI slot can list
            // or execute its contributions. Presentation actions are returned
            // to that recipient rather than executed by Host.
            if matches!(name,"listDeclaredActions"|"invokeDeclaredAction") {
                if params["slot"]!="tray.menu.items"{return Err(denied());}
                return if name=="listDeclaredActions"{
                    Ok(json!(super::tray_contributions::tray_items(&state,context)?))
                }else{
                    Ok(json!(super::tray_contributions::tray_action(&state,params["pluginId"].as_str().ok_or_else(missing)?,params["actionId"].as_str().ok_or_else(missing)?,context)?))
                };
            }
            if context.access.consumer_binding.plugin_id!=CONTENT { return Err(denied()); }
            if name=="listActions" {list(&state)} else {invoke(&state,&params,context)}
        });
        (name.into(),operation)
    }).collect())].into();
    let policy: Policies = [(SERVICE.into(), ["registerAction","listActions","invokeAction","listDeclaredActions","invokeDeclaredAction","registerMethodContribution","unregisterMethodContribution","listMethodContributions","invokeMethodContribution"].into_iter()
        .map(|name|(name.into(),match name{"listDeclaredActions"=>vec!["services.call".into(),"system.tray.read".into()],"invokeDeclaredAction"=>vec!["services.call".into(),"system.tray.control".into()],_=>vec!["services.call".into()]})).collect())].into();
    let events: Policies = [(SERVICE.into(),[(CHANGED.into(),vec!["services.subscribe".into()])].into())].into();
    let contract = service_contract();
    super::remote::builtin::mount(db, life, registry, include_bytes!("package.json"), &contract, &policy, &events, methods)
}

fn service_contract() -> Value {
    let string = json!({"type":"string","minLength":1,"maxLength":128});
    let optional_icon = json!({"type":"string","enum":["speaker","plug","audio-lines"]});
    let order = json!({"type":"integer","minimum":0,"maximum":10000});
    let object = |properties: Value, required: &[&str]| json!({"type":"object","properties":properties,"required":required,"additionalProperties":false});
    json!([{"serviceId":SERVICE,"version":"1.0.0","methods":{
        "registerAction":{"input":object(json!({"slot":string,"id":string,"label":string,"methodLabel":string,"methodLabelEn":string,"order":order,"icon":optional_icon,
            "purpose":{"type":"string","enum":["switch-interface"]},
            "handler":object(json!({"serviceId":string,"method":{"type":"string","minLength":1,"maxLength":64}}),&["serviceId","method"])}),
            &["slot","id","label","handler"]),"output":{"type":"null"}},
        "listActions":{"input":object(json!({}),&[]),"output":{"type":"array","items":object(json!({
            "slot":string,"pluginId":string,"revision":string,"id":string,"label":string,"methodLabel":string,"methodLabelEn":string,"order":order,
            "icon":optional_icon,"switchInterface":{"type":"boolean"}
        }),&["slot","pluginId","revision","id","label","order","switchInterface"])}},
        "invokeAction":{"input":object(json!({"slot":string,"pluginId":string,"revision":string,"actionId":string}),
            &["slot","pluginId","revision","actionId"]),"output":{"type":"null"}},
        "listDeclaredActions":{"input":object(json!({"slot":string}),&["slot"]),"output":{"type":"array"}},
        "invokeDeclaredAction":{"input":object(json!({"slot":string,"pluginId":string,"actionId":string}),&["slot","pluginId","actionId"]),"output":{"type":["string","null"]}},
        "registerMethodContribution":{"input":object(json!({"extension":string,"id":string,"serviceId":string,"method":string,"input":{},"metadata":{"type":"object"}}),&["extension","id","serviceId","method","input","metadata"]),"output":{"type":"object"}},
        "unregisterMethodContribution":{"input":object(json!({"extension":string,"id":string}),&["extension","id"]),"output":{"type":"null"}},
        "listMethodContributions":{"input":object(json!({"extension":string}),&["extension"]),"output":{"type":"array"}},
        "invokeMethodContribution":{"input":object(json!({"extension":string,"pluginId":string,"id":string,"params":{}}),&["extension","pluginId","id","params"]),"output":{}}
    },"events":{(CHANGED):{"type":"null"}}}])
}
