mod native;
mod memory;
pub(crate) use native::{Domains,WeakDomains};
use super::collections::name;
// Native executor validates every compiled operation against this catalog.
#[allow(dead_code)]
pub(crate) mod catalog;
pub(crate) mod media;
mod packages;
pub(crate) mod package_catalog;
pub(crate) mod config;
pub(crate) mod operations;
pub(crate) mod records;
use crate::models::plugin_host::{HostError,ErrorCode,Request,Result};


use serde::{Serialize,Deserialize};
use serde_json::{json,Value};
#[derive(Clone,Debug,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct RecordRef { pub domain:String, pub version:u64, pub table:String, pub key:String, #[serde(default="sqlite")] pub backend:String }
fn sqlite()->String{"sqlite".into()}
impl RecordRef {
 pub(crate) fn validate(&self)->Result<()> {
  let valid=|s:&str,max:usize| !s.is_empty() && s.len()<=max && s.as_bytes()[0].is_ascii_alphabetic() && s.bytes().all(|b|b.is_ascii_alphanumeric()||b"_-".contains(&b));
  if !valid(&self.domain,32)||!valid(&self.table,24)||self.version>9_007_199_254_740_991||!matches!(self.backend.as_str(),"json"|"sqlite"|"memory"){return Err(HostError::invalid("Invalid domain reference"));}
  name(&json!({"key":self.key}),"key",128)?;Ok(())
 }
}

pub(super) fn read_with(request:&Request,mut get:impl FnMut(String,&str,&str)->Result<Value>)->Result<Value>{
 let reference:RecordRef=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid domain reference"))?;reference.validate()?;
 let metadata=get(format!("dm.{}",reference.domain),"format",&reference.backend)?;
 if !metadata.is_null() && metadata["value"]["version"]!=reference.version {return Err(HostError::new(ErrorCode::Conflict,"Domain version mismatch"));}
 let record=get(format!("dt.{}.{}.{}",reference.domain.len(),reference.domain,reference.table),&reference.key,&reference.backend)?;
 if record.is_null(){return Ok(json!({"found":false,"value":null}));}
 if record["value"]["version"]!=reference.version || record["value"].get("value").is_none(){return Err(HostError::new(ErrorCode::Conflict,"Domain record version mismatch"));}
 Ok(json!({"found":true,"value":record["value"]["value"]}))
}
