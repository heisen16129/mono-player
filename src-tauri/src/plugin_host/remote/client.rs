//! Authenticated native consumers share Remote preparation and endpoint dispatch.
use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,gateway::{self,Binding},remote::{self,requests::Prepared},requests::{Deadline,Permit}}};
use serde_json::Value;
use std::sync::Arc;
type EventSink=Arc<dyn Fn(Value)+Send+Sync>;
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Native service gateway is unavailable")}

pub(crate) fn dispatch_authorized(
    state: &HostState, binding: &Binding, module: &str, request: &Request, deadline: Deadline,
    sink: EventSink,
    authorize: impl FnOnce(&crate::plugin_host::storage::domain::Domains, &crate::plugin_host::lifecycle::Lifecycle) -> Result<()>,
) -> Result<Value> {
    deadline.check()?;
    let life = state.lifecycle.try_lock().map_err(|_| HostError::new(ErrorCode::Conflict, "Service lifecycle is busy"))?;
    dispatch_with_lifecycle(state, binding, module, request, deadline, sink, life, authorize)
}

pub(crate) fn dispatch_with_lifecycle(
    state: &HostState, binding: &Binding, module: &str, request: &Request, deadline: Deadline,
    sink: EventSink,
    life: std::sync::MutexGuard<'_, crate::plugin_host::lifecycle::Lifecycle>,
    authorize: impl FnOnce(&crate::plugin_host::storage::domain::Domains, &crate::plugin_host::lifecycle::Lifecycle) -> Result<()>,
) -> Result<Value> {
    deadline.check()?;
    let prepared={
        let life = life;
        let db = state.domains.as_ref().ok_or_else(unavailable)?;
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
        let raw=serde_json::to_vec(request).map_err(|_|HostError::invalid("Invalid native service request"))?;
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


