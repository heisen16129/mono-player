use super::{access::Access,calls::Ticket,delegation::Scope};
use crate::{models::plugin_host::{ErrorCode,HostError,Result,remote::ProviderRuntime},plugin_host::{commands::HostState,requests::Deadline}};
use serde_json::Value;
mod diagnostics;
pub(crate) fn call(state:&HostState,access:&Access,params:Value,deadline:Deadline,ticket:&Ticket,scope:&Scope)->Result<Value>{
 let mut params=params;
 scope.validate(access)?;access.check()?;ticket.check()?;
 let trace=diagnostics::Call::start(access,&params);
 let result=(||{match access.runtime{
  ProviderRuntime::Rust|ProviderRuntime::HostJs=>{
   let endpoint=state.remote_services.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Service registry is unavailable"))?.rust_endpoint(access)?;
   if params.get("trackId").is_some() && params.get("track").is_some() && !endpoint.accepts_input(&params) { if let Some(fields)=params.as_object_mut(){fields.remove("track");} }
   endpoint.call(params,&super::native::CallContext{access,deadline,ticket})
  },
 }})();
 if let Some(trace)=trace{trace.finish(&result);}
 result
}
pub(crate) fn prepare_resource(state:&HostState,access:&Access,params:Value,deadline:Deadline,ticket:&Ticket,module:&str)->Result<Value>{
 let started=std::time::Instant::now();let result=call(state,access,params.clone(),deadline,ticket,&Scope::default())?;deadline.check()?;ticket.check()?;access.check()?;
 let mut resources=state.resource_references.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Resource references are unavailable"))?;
 resources.issue_at(access,module,&params,result,started)
}
