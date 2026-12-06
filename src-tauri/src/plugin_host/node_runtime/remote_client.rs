//! Node consumer requests reuse the common Remote preparation and endpoint dispatcher.
use crate::{models::plugin_host::{DesiredState,ErrorCode,HostError,Request,Result,Runtime},plugin_host::{commands::HostState,gateway::{self,Binding},remote::{self,requests::Prepared},repository,requests::{Deadline,Permit}}};
use serde_json::Value;

fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Node service gateway is unavailable")}
fn authorize(db:&impl crate::plugin_host::repository::Catalog,life:&crate::plugin_host::lifecycle::Lifecycle,binding:&Binding,module:&str)->Result<()>{
    let instance=life.authorize(&binding.plugin_id,&binding.instance_id,Some(super::admission::EXECUTE))?;
    let package=repository::get(db,&binding.plugin_id)?.ok_or_else(unavailable)?;
    if !instance.host_owned || instance.revision!=binding.revision || package.revision!=binding.revision
        || package.data_version!=package.manifest.data_version || package.desired!=DesiredState::Enabled || !package.grants.iter().any(|grant|grant==super::admission::EXECUTE)
        || !package.manifest.modules.iter().any(|item|item.id==module && item.runtime==Runtime::Node){
        return Err(HostError::new(ErrorCode::PermissionDenied,"Node consumer identity is invalid"));
    }
    Ok(())
}

pub(crate) fn dispatch(state:&HostState,binding:&Binding,module:&str,request:&Request,deadline:Deadline,sink:super::host_api::EventSink)->Result<Value>{
    dispatch_authorized(state, binding, module, request, deadline, sink, |db, life| authorize(db, life, binding, module))
}

pub(crate) fn dispatch_authorized(
    state: &HostState, binding: &Binding, module: &str, request: &Request, deadline: Deadline,
    sink: super::host_api::EventSink,
    authorize: impl FnOnce(&crate::plugin_host::storage::domain::Domains, &crate::plugin_host::lifecycle::Lifecycle) -> Result<()>,
) -> Result<Value> {
    deadline.check()?;
    let prepared={
        let db = state.domains.as_ref().ok_or_else(unavailable)?;
        let life=state.lifecycle.try_lock().map_err(|_|HostError::new(ErrorCode::Conflict,"Service lifecycle is busy"))?;
        authorize(db,&life)?;
        if request.method=="services.cancel"{
            #[derive(serde::Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Cancel{request_id:String}
            let input:Cancel=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid cancellation"))?;
            if input.request_id.is_empty() || input.request_id.len()>128 || !input.request_id.bytes().all(|byte|byte.is_ascii_alphanumeric() || matches!(byte,b'_'|b'-')){return Err(HostError::invalid("Invalid cancellation identifier"));}
            let lease=life.authorize(&binding.plugin_id,&binding.instance_id,None)?.lease();
            state.remote_calls.cancel_or_remember(binding,module,&input.request_id,lease)?;return Ok(Value::Null);
        }
        if request.method=="services.events.subscribe"{
            state.remote_services.lock().map_err(|_|unavailable())?.bind_event_sink(binding,module,sink);
        }
        let raw=serde_json::to_vec(request).map_err(|_|HostError::invalid("Invalid Node service request"))?;
        let mut prepared=None;
        gateway::dispatch_with(&life,binding,&raw,|request|{
            prepared=Some(remote::requests::prepare_for_module(state,db,&life,binding,module,request)?);Ok(Value::Null)
        })?;
        prepared.ok_or_else(unavailable)?
    };
    match prepared{
        Prepared::Immediate(value)=>Ok(value),
        Prepared::Call{access,params,delegation,operation_id,module,handle,request_id,resource,durable}=>{
            let _permit=Permit::acquire(&state.deferred_pending,&binding,&access.method)?;
            let ticket=if durable{state.remote_calls.start_durable(binding,&module,&request_id,&handle,operation_id.as_deref().ok_or_else(||HostError::invalid("Missing operation identifier"))?,&access)?}
                else{state.remote_calls.start_operation(binding,&module,&request_id,&handle,operation_id.as_deref())?};
            if resource{remote::invoke::prepare_resource(state,&access,params,deadline,&ticket,&module)}
                else{remote::invoke::call(state,&access,params,deadline,&ticket,&delegation)}
        }
    }
}


