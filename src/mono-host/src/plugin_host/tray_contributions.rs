//! Resolve declarative slot actions through the existing authenticated Remote
//! gateway. The tray never executes a client-supplied service/method/params.
use crate::{models::plugin_host::{DesiredState,ErrorCode,HostError,PackageSlotAfter,PackageSlotAction,PackageSlotKind,PackageSlotView,Result,Runtime,RuntimeState}};
use serde_json::{json,Value};
use super::{CoreState,gateway::Binding,remote::{access::Access,native::CallContext,invoke},requests::Deadline};
use std::time::Duration;
const LIMIT:usize=16;
const VISIBILITY_EXTENSION:&str="mono.tray-menu.visibility";
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Tray contribution is unavailable or not authorized")}
#[derive(Clone)]
struct Entry { owner:Binding,module:String,id:String,label:String,icon:Option<String>,order:i32,action:PackageSlotAction }
fn verify_tray(state:&CoreState,context:&CallContext<'_>)->Result<()> {
    context.check()?;
    // This built-in UI is the trusted recipient of tray clicks. A third-party
    // caller cannot impersonate it to delegate another package's permissions.
    let db=state.domains.as_ref().ok_or_else(denied)?;
    let binding=&context.access.consumer_binding;
    let trusted={let life=context.deadline.lock(&state.lifecycle)?;life.instance(&binding.instance_id).is_some_and(|item|life.instance_in_scope(item,mono_ipc_protocol::desktop::WindowScope::Tray))};
    if !trusted||super::repository::get(db,&binding.plugin_id)?.is_none_or(|p|p.trust!=super::manifest::Trust::Builtin||p.revision!=binding.revision){return Err(denied());}Ok(())
}
fn declared(state:&CoreState,context:&CallContext<'_>)->Result<Vec<Entry>>{
    verify_tray(state,context)?;
    let (instances,application)={let life=context.deadline.lock(&state.lifecycle)?;(life.snapshot(),life.application_window().map(str::to_owned))};
    let mut items=Vec::new();
    let db=state.domains.as_ref().ok_or_else(denied)?;
    for package in super::storage::domain::package_catalog::list(db,&super::storage::sqlite::Control::new(context.deadline))?{
        if super::retired_builtin(&package.manifest.id){continue;}
        if package.desired!=DesiredState::Enabled||package.data_version!=package.manifest.data_version{continue;}
        for module in &package.manifest.modules{
            let Some(instance)=instances.iter().find(|item|item.plugin_id==package.manifest.id&&item.revision==package.revision&&item.state==RuntimeState::Running
                && (if module.runtime==Runtime::Client{application.is_some()&&item.window_id==application}else{item.host_owned})) else{continue;};
            let owner=Binding{plugin_id:package.manifest.id.clone(),instance_id:instance.instance_id.clone(),revision:package.revision.clone()};
            for spec in &module.ui_slots{
                if spec.slot!="tray.menu.items"||spec.kind!=PackageSlotKind::List||spec.view!=PackageSlotView::Label{continue;}
                let Some(action)=spec.action.clone() else{continue;};
                items.push(Entry{owner:owner.clone(),module:module.id.clone(),id:spec.id.clone(),label:spec.label.clone(),icon:spec.icon.clone(),order:spec.order.unwrap_or(100),action});
            }
        }
    }
    items.sort_by(|a,b|(a.order,&a.owner.plugin_id,&a.id).cmp(&(b.order,&b.owner.plugin_id,&b.id)));Ok(items)
}
fn capture(state:&CoreState,entry:&Entry,service:&str,method:&str,params:&Value,predicate:bool,deadline:Deadline)->Result<Access>{
    let db=state.domains.as_ref().ok_or_else(denied)?;
    let life=deadline.lock(&state.lifecycle)?;let registry=deadline.lock(&state.remote_services)?;
    if predicate&&!registry.has_contribution(service,method,VISIBILITY_EXTENSION){return Err(denied());}
    let access=registry.capture_by_service(db,&life,&entry.owner,&entry.module,service,method)?;
    if !registry.rust_endpoint(&access)?.accepts_input(params){return Err(HostError::invalid("Tray action parameters do not match the Remote contract"));}
    Ok(access)
}
fn execute(state:&CoreState,entry:&Entry,access:&Access,params:Value,deadline:Deadline,context:&CallContext<'_>)->Result<Value>{
    let ticket=state.remote_calls.start(&entry.owner,&entry.module,&uuid::Uuid::new_v4().to_string(),"tray-slot-action")?.inherit_cancellation(context.ticket);
    let value=invoke::call(state,access,params,deadline,&ticket,&Default::default())?;context.check()?;Ok(value)
}
fn visible(state:&CoreState,entry:&Entry,context:&CallContext<'_>)->Result<bool>{
    let deadline=context.deadline.limit(std::time::Instant::now()+Duration::from_secs(2));
    capture(state,entry,&entry.action.service_id,&entry.action.method,&entry.action.params,false,deadline)?;
    let Some(when)=&entry.action.visible_when else{return Ok(true);};
    let access=capture(state,entry,&when.service_id,&when.method,&when.params,true,deadline)?;
    Ok(execute(state,entry,&access,when.params.clone(),deadline,context)?==when.equals)
}
pub(crate) fn tray_items(state:&CoreState,context:&CallContext<'_>)->Result<Vec<Value>>{
    let mut result=Vec::new();
    for entry in declared(&state,context)?{
        if !visible(&state,&entry,context).unwrap_or(false){continue;}
        result.push(json!({"pluginId":entry.owner.plugin_id,"action":entry.id,"label":entry.label,"icon":entry.icon,"order":entry.order}));
        if result.len()>=LIMIT{break;}
    }
    context.check()?;Ok(result)
}
pub(crate) fn tray_action(state:&CoreState,plugin:&str,id:&str,context:&CallContext<'_>)->Result<Option<PackageSlotAfter>>{
    let entry=declared(&state,context)?.into_iter().find(|entry|entry.owner.plugin_id==plugin&&entry.id==id).ok_or_else(denied)?;
    // Re-evaluate current visibility and re-capture current provider authorization.
    if !visible(&state,&entry,context)?{return Err(denied());}
    let access=capture(&state,&entry,&entry.action.service_id,&entry.action.method,&entry.action.params,false,context.deadline)?;
    execute(&state,&entry,&access,entry.action.params.clone(),context.deadline,context)?;Ok(entry.action.after)
}

