use super::access::Access;use crate::plugin_host::node_runtime::host_api::OwnData;
use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{requests::Deadline,storage::domain::RecordRef}};
use serde::Deserialize;
use serde_json::Value;
#[derive(Default,Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Scope{domain_records:Vec<RecordRef>}
pub(crate) type Handler<'a>=dyn Fn(&Request,Deadline)->Result<Value>+'a;
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Domain record delegation is not authorized")}
impl Scope{
 pub(crate) fn validate(&self,access:&Access)->Result<()>{
  if self.domain_records.len()>16{return Err(HostError::invalid("Too many delegated domain records"));}
  for record in &self.domain_records{record.validate()?;}
  if !self.domain_records.is_empty() && !access.permissions.iter().any(|p|p=="storage.read"){return Err(denied());}access.check()
 }
 
 pub(crate) fn read_controlled(&self,host:&OwnData,access:&Access,request:&Request,deadline:Deadline,check:&dyn Fn()->Result<()>,control:&crate::plugin_host::storage::sqlite::Control)->Result<Value>{
  let record:RecordRef=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid delegated domain reference"))?;
  self.validate(access)?;
  if request.method!="storage.domain.get" || !self.domain_records.contains(&record){return Err(denied());}
  let value=host.read_consumer_controlled(&access.binding,&access.consumer_binding,request,deadline,check,control)?;access.check()?;Ok(value)
 }
}


