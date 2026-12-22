use super::access::Access;
use crate::{models::plugin_host::{HostError,ErrorCode,Request,Result},plugin_host::{commands::HostState,gateway::Binding,lifecycle::Lifecycle}};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Acknowledge{subscription_id:String,sequence:u64,#[serde(rename="topic")] _topic:Option<String>}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Catalog{after:Option<String>}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Resolve{service_id:String}
#[derive(Deserialize)]#[serde(deny_unknown_fields)]struct Release{handle:String}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Call{handle:Option<String>,service_id:Option<String>,expected_provider:Option<ExpectedProvider>,method:String,params:Value,operation_id:Option<String>,#[serde(default)]durable:bool,#[serde(default)]delegation:super::delegation::Scope}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Status{handle:Option<String>,service_id:Option<String>,operation_id:String}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct ResourceInput{handle:String,track_id:String,quality_id:String,operation_id:Option<String>}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct ReleaseResource{reference_id:String}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct ReadResource{reference_id:String,offset:u64,max_bytes:u32,operation_id:Option<String>}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Subscribe{handle:Option<String>,service_id:Option<String>,expected_provider:Option<ExpectedProvider>,topic:String,subscription_id:uuid::Uuid,#[serde(default)]defer_activation:bool,band_count:Option<u16>}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Unsubscribe{subscription_id:String}
pub(crate) enum Prepared{Immediate(Value),Call{access:Access,params:Value,delegation:super::delegation::Scope,operation_id:Option<String>,module:String,handle:String,request_id:String,resource:bool,durable:bool}}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(super) struct ExpectedProvider{plugin_id:String,instance_id:String,revision:String}
impl ExpectedProvider {
 pub(super) fn check(&self,binding:&Binding)->Result<()>{
  if self.plugin_id!=binding.plugin_id || self.instance_id!=binding.instance_id || self.revision!=binding.revision {
   return Err(HostError::new(ErrorCode::PluginDisabled,"Remote provider identity changed"));
  }
  Ok(())
 }
}
fn service_receipt_scope(service:&str)->String{format!("service:{service}")}
fn status_for_module(state:&HostState,binding:&Binding,module:&str,request:&Request)->Result<Value>{
 let params:Status=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;
 let scope=match (params.handle,params.service_id){
  (Some(handle),None) if !handle.contains(':')=>handle,
  (None,Some(service)) if crate::plugin_host::manifest::valid_name(&service)=>service_receipt_scope(&service),
  _=>return Err(invalid()),
 };
 state.remote_calls.status(binding,module,&scope,&params.operation_id)
}
fn invalid()->HostError{HostError::invalid("Invalid remote service request")}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Remote service registry is unavailable")}
pub(crate) fn operation_status(state:&HostState,lifecycle:&Lifecycle,binding:&Binding,request:&Request)->Result<Value>{
 let db = state.domains.as_ref().ok_or_else(unavailable)?;
 let module=consumer_module(state,db,lifecycle,binding)?;
 lifecycle.require_gateway()?;
 status_for_module(state,binding,&module,request)
}
pub(crate) fn consumer_module(state:&HostState,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,binding:&Binding)->Result<String>{
 if let Some(module)=super::consumer::builtin_module(db,lifecycle,binding)?{return Ok(module);}
 if let Some(module)=state.trusted_ui.lock().map_err(|_|unavailable())?.consumer_module(lifecycle,binding)?{return Ok(module);}
 Err(HostError::new(ErrorCode::PermissionDenied, "No active frontend module belongs to this caller"))
}
pub(crate) fn prepare(state:&HostState,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,binding:&Binding,request:&Request)->Result<Prepared>{
 let module=consumer_module(state,db,lifecycle,binding)?;
 prepare_for_module(state,db,lifecycle,binding,&module,request)
}
/// The transport supplies this module after validating its authenticated activation.
pub(crate) fn prepare_for_module(state:&HostState,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,binding:&Binding,module:&str,request:&Request)->Result<Prepared>{
 let module=module.to_string();
 if !matches!(request.method.as_str(),"services.release"|"services.events.unsubscribe"|"services.resources.release"){lifecycle.require_gateway()?;}
 if request.method=="services.operations.status"{return Ok(Prepared::Immediate(status_for_module(state,binding,&module,request)?));}
 
 let mut registry=state.remote_services.lock().map_err(|_|unavailable())?;
 match request.method.as_str(){
  "services.resources.read"=>{let input:ReadResource=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;let (captured,resource_id)=state.resource_references.lock().map_err(|_|unavailable())?.reader(binding,&module,&input.reference_id)?;let access=registry.authorize_resource_reader(db,lifecycle,binding,&module,&captured)?;let params=serde_json::json!({"resourceId":resource_id,"offset":input.offset,"maxBytes":input.max_bytes});super::music::validate("readResource",&params,false)?;Ok(Prepared::Call{access,params,delegation:super::delegation::Scope::default(),operation_id:input.operation_id,module,handle:input.reference_id,request_id:request.request_id.clone(),resource:false,durable:false})},
  "services.resources.prepare"=>{let input:ResourceInput=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;let access=registry.capture_music_resource(db,lifecycle,binding,&module,&input.handle)?;let params=serde_json::json!({"trackId":input.track_id,"qualityId":input.quality_id});super::music::validate("resolve",&params,false)?;Ok(Prepared::Call{access,params,delegation:super::delegation::Scope::default(),operation_id:input.operation_id,module,handle:input.handle,request_id:request.request_id.clone(),resource:true,durable:false})},
  "services.resources.release"=>{let input:ReleaseResource=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;state.resource_references.lock().map_err(|_|unavailable())?.release(binding,&module,&input.reference_id)?;state.remote_calls.cancel_handle(binding,&module,&input.reference_id)?;Ok(Prepared::Immediate(Value::Null))},
  "services.events.subscribe"=>{
   let params:Subscribe=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;
   let id=params.subscription_id.to_string();
   let response=match (params.handle,params.service_id){
    (Some(handle),None) if params.expected_provider.is_none()=>registry.subscribe(binding,&module,&handle,&params.topic,id,params.defer_activation,params.band_count)?,
    (None,Some(service)) if crate::plugin_host::manifest::valid_name(&service)=>registry.subscribe_by_service(db,lifecycle,binding,&module,&service,&params.topic,params.expected_provider.as_ref(),id,params.defer_activation,params.band_count)?,
    _=>return Err(invalid()),
   };
   Ok(Prepared::Immediate(response))
  },
  "services.events.activate"=>{let params:Unsubscribe=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;registry.activate_event(binding,&module,&params.subscription_id)?;Ok(Prepared::Immediate(Value::Null))},
  "services.events.ack"=>{let params:Acknowledge=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;if params.sequence==0 || params.sequence>9_007_199_254_740_991{return Err(invalid());}registry.acknowledge_event(binding,&module,&params.subscription_id,params.sequence)?;Ok(Prepared::Immediate(Value::Null))},
  "services.events.unsubscribe"=>{let params:Unsubscribe=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;registry.unsubscribe(binding,&module,&params.subscription_id)?;Ok(Prepared::Immediate(Value::Null))},
  "services.catalog"=>{let params:Catalog=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;if params.after.as_ref().is_some_and(|after|after.len()>1024 || !after.is_ascii()){return Err(invalid());}Ok(Prepared::Immediate(registry.catalog(db,lifecycle,binding,&module,params.after.as_deref())?))},
  "services.resolve"=>{let params:Resolve=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;if !crate::plugin_host::manifest::valid_name(&params.service_id){return Err(invalid());}Ok(Prepared::Immediate(registry.resolve(db,lifecycle,binding,&module,&params.service_id)?))},
  "services.call"=>{
   let params:Call=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;
   let (access,handle)=match (params.handle,params.service_id){
    (Some(handle),None) if params.expected_provider.is_none()=>(registry.capture_authorized(db,lifecycle,binding,&module,&handle,&params.method)?,handle),
    (None,Some(service)) if crate::plugin_host::manifest::valid_name(&service)=>{
     let access=registry.capture_by_service(db,lifecycle,binding,&module,&service,&params.method)?;
     if let Some(expected)=&params.expected_provider{expected.check(&access.binding)?;}
     // A direct receipt is scoped by the authenticated caller and service.
     (access,service_receipt_scope(&service))
    },
    _=>return Err(invalid()),
   };
   params.delegation.validate(&access)?;
   if params.durable{if params.operation_id.is_none(){return Err(invalid());}super::durable::authorize(state.domains.as_ref().ok_or_else(unavailable)?,lifecycle,binding,&module,"tasks.write")?;}
   Ok(Prepared::Call{access,params:params.params,delegation:params.delegation,operation_id:params.operation_id,module,handle,request_id:request.request_id.clone(),resource:false,durable:params.durable})
  },
  "services.release"=>{let params:Release=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;registry.release(binding,&module,&params.handle)?;state.remote_calls.cancel_handle(binding,&module,&params.handle)?;Ok(Prepared::Immediate(Value::Null))},
  _=>Err(invalid()),
 }
}


#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct HistoryRead{operation_id:String}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct HistoryList{before:Option<String>}
pub(crate) fn operation_history(state:&HostState,lifecycle:&Lifecycle,binding:&Binding,request:&Request)->Result<Value>{
 let db=state.domains.as_ref().ok_or_else(unavailable)?;
 let module=consumer_module(state,db,lifecycle,binding)?;
 super::durable::authorize(db,lifecycle,binding,&module,"tasks.read")?;
 let live=state.remote_calls.live_operations(binding,&module)?;let journal=state.remote_calls.journal()?;
 let result=if request.method=="services.operations.read"{
  let input:HistoryRead=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;
  if !uuid::Uuid::parse_str(&input.operation_id).is_ok_and(|value|value.hyphenated().to_string()==input.operation_id){return Err(invalid());}
  serde_json::to_value(journal.read(binding,&module,&input.operation_id,live.contains(&input.operation_id))?).map_err(|_|unavailable())?
 }else{
  let input:HistoryList=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;
  if input.before.as_ref().is_some_and(|value|!uuid::Uuid::parse_str(value).is_ok_and(|id|id.hyphenated().to_string()==*value)){return Err(invalid());}
  serde_json::to_value(journal.list(binding,&module,input.before.as_deref(),&live)?).map_err(|_|unavailable())?
 };
 super::durable::authorize(state.domains.as_ref().ok_or_else(unavailable)?,lifecycle,binding,&module,"tasks.read")?;
 Ok(result)
}
