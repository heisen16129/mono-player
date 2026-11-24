pub(super) mod collections;
mod native;
pub(crate) mod sqlite;
pub(crate) mod domain;
pub(crate) mod application;
mod json;
mod document;
mod memory;
use super::gateway::Binding;

use crate::models::plugin_host::{HostError,Request,Result};


use serde_json::{json, Value};

/// Identity comes exclusively from the native binding, never request params.
/// This stores bounded JSON values, not files or application-wide settings.


pub(crate) fn sqlite_request(request:&Request)->bool{!matches!(request.params.get("backend").and_then(Value::as_str),Some("json"|"memory"))}
pub(crate) fn dispatch_sqlite(domains:&domain::Domains,binding:&Binding,request:&Request,runtime:crate::models::sqlite_domain::RecordRuntime,control:&sqlite::Control,wait:bool)->Result<Value>{
 domain::records::dispatch(domains,crate::models::sqlite_domain::RecordOperation{binding:binding.clone(),request:request.clone(),runtime},control,wait)
}

pub(crate) fn dispatch_native(domains:&domain::Domains,binding:&Binding,request:&Request,runtime:crate::models::sqlite_domain::RecordRuntime,control:&sqlite::Control,wait:bool)->Result<Value>{
 if request.params.get("backend").and_then(Value::as_str)==Some("memory"){
  domain::records::authorize_request(domains,crate::models::sqlite_domain::RecordOperation{binding:binding.clone(),request:request.clone(),runtime},control,wait)?;
  return domains.memory(&binding.plugin_id,request,control);
 }
 if sqlite_request(request){return dispatch_sqlite(domains,binding,request,runtime,control,wait);}
 domains.files(control,|root|{
  domain::records::authorize_request(domains,crate::models::sqlite_domain::RecordOperation{binding:binding.clone(),request:request.clone(),runtime},control,wait)?;
  let root=root.join("plugin-storage-json");
  if request.method=="storage.domain.get"{return domain::read_with(request,|collection,key,backend|{
   if backend!="json"{return Err(HostError::invalid("Storage backend is not registered"));}
   json::dispatch_at(&root,&binding.plugin_id,&Request{api_version:2,request_id:request.request_id.clone(),method:"storage.kv.get".into(),params:json!({"collection":collection,"key":key})})
  });}
  let mut request=request.clone();let backend=request.params.as_object_mut().and_then(|params|params.remove("backend")).unwrap_or(json!("json"));
  if backend!="json"{return Err(HostError::invalid("Storage backend is not registered"));}json::dispatch_at(&root,&binding.plugin_id,&request)
 })
}




