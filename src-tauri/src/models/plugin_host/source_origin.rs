use serde::{Deserialize,Serialize};
#[derive(Clone,Debug,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct SourceOrigin{
 pub schema_version:u8,pub plugin_id:String,pub revision:String,pub module_id:String,pub service_id:String,pub contract_version:String,
}

impl SourceOrigin{
 // A business selection hint, never an authenticated connection or grant.
 pub(crate) fn from_parts(plugin:&str,revision:&str,module:&str,service:&str,version:&str)->Self{Self{schema_version:1,plugin_id:plugin.into(),revision:revision.into(),module_id:module.into(),service_id:service.into(),contract_version:version.into()}}
 pub(crate) fn from_raw(value:Option<&serde_json::Value>)->Option<Self>{let value=serde_json::from_value::<Self>(value?.get("monoSource")?.clone()).ok()?;(value.schema_version==1).then_some(value)}
 pub(crate) fn raw(&self)->serde_json::Value{self.stamp(None)}
 pub(crate) fn stamp(&self,raw:Option<&serde_json::Value>)->serde_json::Value{let mut value=raw.and_then(serde_json::Value::as_object).cloned().unwrap_or_default();value.insert("monoSource".into(),serde_json::json!(self));serde_json::Value::Object(value)}
}
