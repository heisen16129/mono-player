use super::{Dispatch,Deadline,Permit};
use crate::{models::plugin_host::{ErrorCode,HostError,Result,Request,config::ConfigRuntime},plugin_host::{commands::HostState,gateway::{self,Binding},lifecycle::Lifecycle,storage::sqlite::Control,configuration}};
use serde_json::Value;
use std::{sync::atomic::Ordering,time::Duration};
use crate::context::HostContext as AppHandle;

fn permission(method:&str)->&'static str{if method=="config.get"{"config.read"}else{"config.write"}}
fn capture(life:&Lifecycle,binding:&Binding,raw:&[u8],deadline:Deadline)->Result<(Request,Control)>{
    let instance=life.authorize(&binding.plugin_id,&binding.instance_id,None)?;
    let mut parsed=None;
    gateway::dispatch_with(life,binding,raw,|request|{
        if !matches!(request.method.as_str(),"config.get"|"config.set"){return Err(HostError::invalid("Expected configuration request"));}
        parsed=Some(request.clone());Ok(Value::Null)
    })?;
    let lease=instance.lease();let gateway=life.gateway_lease();
    let control=Control::checked(deadline,move||{
        if gateway.as_ref().is_some_and(|gateway|!gateway.upgrade().is_some_and(|gateway|gateway.load(Ordering::Acquire))){return Err(HostError::new(ErrorCode::ServiceUnavailable,"Configuration gateway was revoked"));}
        if !lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)){return Err(HostError::new(ErrorCode::PluginDisabled,"Configuration instance was revoked"));}Ok(())
    });
    Ok((parsed.ok_or_else(||HostError::invalid("Expected configuration request"))?,control))
}
pub(super) fn prepare(state:&HostState,plugin_id:String,instance_id:String,request:Value)->Result<Dispatch>{
    let deadline=Deadline::after(Duration::from_secs(30));
    let(binding,request,control)={
        let life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Host state is unavailable"))?;
        let instance=life.authorize(&plugin_id,&instance_id,None)?;
        let binding=Binding{plugin_id,instance_id,revision:instance.revision.clone()};
        let raw=serde_json::to_vec(&request).map_err(|_|HostError::invalid("Invalid configuration request"))?;
        let(request,control)=capture(&life,&binding,&raw,deadline)?;(binding,request,control)
    };
    let permit=Permit::acquire(&state.deferred_pending,&binding,&request.method)?;
    Ok(Dispatch::Config(binding,request,control,permit,deadline))
}
pub(super) fn execute(app:&AppHandle,binding:&Binding,request:&Request,control:&Control,deadline:Deadline)->Result<Value>{
    let state=app.state::<HostState>();
    super::authorized(&state.lifecycle,binding,permission(&request.method),||deadline.check())?;
    let engine=state.domains.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery"))?;
    let value=configuration::runtime::dispatch(engine,binding,request,ConfigRuntime::Browser,control)?;
    if request.method=="config.set"{crate::plugin_host::plugin_manager_service::emit(app,"configChanged",Value::String(binding.plugin_id.clone()));}
    super::authorized(&state.lifecycle,binding,permission(&request.method),||deadline.check())?;Ok(value)
}

