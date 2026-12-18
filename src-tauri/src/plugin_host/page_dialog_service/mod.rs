use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Result, Runtime};
use serde_json::{Value,json};
use std::sync::Arc;
use tauri::Manager;
use super::{commands::HostState, gateway::Binding, lifecycle::Lifecycle, repository,
    remote::{native::{CallContext,Method,Methods}, registry::{Policies,Registry}}};

pub(crate) const SERVICE: &str = "mono.page-dialog-host-service";
const OPEN: &str = "pageDialogRequested";
fn unavailable() -> HostError { HostError::new(ErrorCode::ServiceUnavailable,"Plugin page dialog is unavailable") }
fn denied() -> HostError { HostError::new(ErrorCode::PermissionDenied,"Plugin page dialog is not authorized") }

fn open(state: &HostState, params: &Value, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    let caller = &context.access.consumer_binding;
    let package = {
        let db = state.catalog.lock().map_err(|_|unavailable())?;
        repository::get(db.as_ref().ok_or_else(unavailable)?,&caller.plugin_id)?.ok_or_else(denied)?
    };
    let page_id = params["pageId"].as_str().ok_or_else(denied)?;
    let mut pages = package.manifest.modules.iter().filter(|module|module.runtime==Runtime::IsolatedWeb);
    if package.revision!=caller.revision || package.desired!=DesiredState::Enabled
        || !package.manifest.modules.iter().any(|module|module.runtime==Runtime::Node && module.id==context.access.consumer_module)
        || !pages.next().is_some_and(|page|page.id==page_id) || pages.next().is_some() {
        return Err(denied());
    }
    let click = state.plugin_actions.consume(caller,params["interactionId"].as_str().ok_or_else(denied)?,false)?;
    let mut registry = state.remote_services.lock().map_err(|_|unavailable())?;
    let provider = registry.rust_provider_binding(SERVICE,SERVICE).ok_or_else(unavailable)?;
    let delivery = registry.emit_owned_rust(&provider,&click.recipient,SERVICE,OPEN,&json!({
        "pluginId":caller.plugin_id,"revision":caller.revision,"slot":click.slot,"actionId":click.action_id,"pageId":page_id
    }))?;
    if delivery["delivered"].as_u64().unwrap_or_default()==0 {return Err(unavailable());}
    Ok(Value::Null)
}

pub(crate) fn ensure(app:&tauri::AppHandle,db:&impl repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding> {
    if let Some(binding)=registry.rust_provider_binding(SERVICE,SERVICE) {
        if life.authorize(&binding.plugin_id,&binding.instance_id,None).is_ok(){return Ok(binding);}
    }
    let app=app.clone();
    let op:Method=Arc::new(move|params,context|open(&app.state::<HostState>(),&params,context));
    let methods:Methods=[(SERVICE.into(),[("openPageDialog".into(),op)].into())].into();
    let policy:Policies=[(SERVICE.into(),[("openPageDialog".into(),vec!["services.call".into()])].into())].into();
    let events:Policies=[(SERVICE.into(),[(OPEN.into(),vec!["services.subscribe".into()])].into())].into();
    let string=json!({"type":"string","minLength":1,"maxLength":128});
    let contract=json!([{"serviceId":SERVICE,"version":"1.0.0","methods":{"openPageDialog":{
        "input":{"type":"object","properties":{"pageId":string,"interactionId":{"type":"string","minLength":36,"maxLength":36}},
            "required":["pageId","interactionId"],"additionalProperties":false},"output":{"type":"null"}
    }},"events":{(OPEN):{"type":"object","properties":{
        "pluginId":string,"revision":string,"slot":string,"actionId":string,"pageId":string
    },"required":["pluginId","revision","slot","actionId","pageId"],"additionalProperties":false}}}]);
    super::remote::builtin::mount(db,life,registry,include_bytes!("manifest.json"),&contract,&policy,&events,methods)
}
