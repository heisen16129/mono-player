use super::{access::SourceRole,delegation::Scope,invoke};
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{commands::HostState,gateway::Binding,requests::Deadline}};
use serde_json::Value;use sha2::{Digest,Sha256};
pub(crate) fn track_params(id: &str, raw: Option<&Value>, detail: Option<&Value>, include_detail: bool) -> Value {
 let mut params=serde_json::json!({"trackId":id});
 if let Some(track)=raw.and_then(|raw|raw.get("track")).filter(|track|track["id"].as_str()==Some(id)){
  params["track"]=track.clone();
 }
 if include_detail {
  if let Some(detail)=detail.or_else(||raw.and_then(|raw|raw.get("detail"))){params["detail"]=detail.clone();}
 }
 params
}
const PREFIX:&str="mono-provider:";
pub(crate) struct SourceReply{pub data:Value,pub name:String,pub origin:crate::models::plugin_host::source_origin::SourceOrigin}
pub(crate) fn is_standard(id:&str)->bool{id.starts_with(PREFIX)}
pub(crate) fn provider_id(binding:&Binding,service:&str)->String{format!("{PREFIX}{}.{:x}",binding.instance_id,Sha256::digest(service.as_bytes()))}
pub(crate) fn matches_service_id(id:&str,service:&str)->bool{id.strip_prefix(PREFIX).and_then(|id|id.split_once('.')).is_some_and(|(instance,digest)|uuid::Uuid::parse_str(instance).is_ok() && digest==format!("{:x}",Sha256::digest(service.as_bytes())))}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Standard source registry is unavailable")}
pub(crate) fn catalog(state:&HostState,consumer:&Binding)->Result<Vec<Value>>{
 let storage=state.catalog.lock().map_err(|_|unavailable())?;let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;let db=storage.as_ref().ok_or_else(unavailable)?;super::access::authorize_source_consumer(db,&life,consumer,SourceRole::Catalog)?;let mut registry=state.remote_services.lock().map_err(|_|unavailable())?;crate::plugin_host::host_js::ensure_registered(state,db,&mut life,&mut registry)?;registry.music_catalog(db,&life,consumer)
}
pub(crate) fn lyrics_catalog(state:&HostState,consumer:&Binding)->Result<Vec<Value>>{
 let storage=state.catalog.lock().map_err(|_|unavailable())?;
 let db=storage.as_ref().ok_or_else(unavailable)?;
 let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;
 super::access::authorize_source_consumer(db,&life,consumer,SourceRole::Catalog)?;
 let mut registry=state.remote_services.lock().map_err(|_|unavailable())?;
 if let Err(error)=crate::plugin_host::host_js::ensure_registered(state,db,&mut life,&mut registry) {
  eprintln!("[host-js] lyrics source registration failed: {}",error.message);
 }
 registry.lyrics_catalog(db,&life,consumer)
}
pub(crate) fn capture_lyrics(state:&HostState,consumer:&Binding,id:&str,method:&str)->Result<(super::access::Access,String)>{
 if !is_standard(id){return Err(HostError::invalid("Invalid standard provider identity"));}let storage=state.catalog.lock().map_err(|_|unavailable())?;let life=state.lifecycle.lock().map_err(|_|unavailable())?;state.remote_services.lock().map_err(|_|unavailable())?.capture_lyrics_source(storage.as_ref().ok_or_else(unavailable)?,&life,consumer,id,method)
}
pub(crate) fn call_lyrics(state:&HostState,consumer:&Binding,id:&str,method:&str,params:Value,deadline:Deadline,parent:&super::calls::Ticket)->Result<SourceReply>{
 let (access,name)=capture_lyrics(state,consumer,id,method)?;let request_id=uuid::Uuid::new_v4().to_string();let ticket=state.remote_calls.start(consumer,&access.consumer_module,&request_id,id)?.inherit_cancellation(parent);let data=match invoke::call(state,&access,params,deadline,&ticket,&Scope::default()){Err(error) if method=="resolve" && error.code==ErrorCode::NotFound=>Value::Null,result=>result?};Ok(SourceReply{data,name,origin:crate::models::plugin_host::source_origin::SourceOrigin::from_parts(&access.binding.plugin_id,&access.binding.revision,&access.provider_module,&access.service,"1.0.0")})
}
pub(crate) fn capture(state:&HostState,consumer:&Binding,id:&str,method:&str)->Result<(super::access::Access,String)>{
 if !is_standard(id){return Err(HostError::invalid("Invalid standard provider identity"));}
 let storage=state.catalog.lock().map_err(|_|unavailable())?;let life=state.lifecycle.lock().map_err(|_|unavailable())?;state.remote_services.lock().map_err(|_|unavailable())?.capture_music_source(storage.as_ref().ok_or_else(unavailable)?,&life,consumer,id,method)
}
pub(crate) fn call(state:&HostState,consumer:&Binding,id:&str,method:&str,params:Value,deadline:Deadline,parent:&super::calls::Ticket)->Result<SourceReply>{
 if !is_standard(id){return Err(HostError::invalid("Invalid standard provider identity"));}
 let (access,name)=capture(state,consumer,id,method)?;
 let request_id=uuid::Uuid::new_v4().to_string();let ticket=state.remote_calls.start(consumer,&access.consumer_module,&request_id,id)?.inherit_cancellation(parent);let data=invoke::call(state,&access,params,deadline,&ticket,&Scope::default())?;Ok(SourceReply{data,name,origin:crate::models::plugin_host::source_origin::SourceOrigin::from_parts(&access.binding.plugin_id,&access.binding.revision,&access.provider_module,&access.service,"3.0.0")})
}
