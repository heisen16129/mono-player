use super::access::Access;
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{storage::domain::RecordRef}};
use serde::Deserialize;
#[derive(Default,Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Scope{domain_records:Vec<RecordRef>}
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Domain record delegation is not authorized")}
impl Scope{
 pub(crate) fn validate(&self,access:&Access)->Result<()>{
  if self.domain_records.len()>16{return Err(HostError::invalid("Too many delegated domain records"));}
  for record in &self.domain_records{record.validate()?;}
  if !self.domain_records.is_empty() && !access.permissions.iter().any(|p|p=="storage.read"){return Err(denied());}access.check()
 }
 
}
