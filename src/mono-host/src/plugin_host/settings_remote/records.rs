//! Existing application records exposed through namespaced settings, without moving data.
use super::model::Declaration;
use serde_json::{json,Value};
use crate::models::plugin_host::{HostError,Result};
use super::super::storage::application::records::appearance_key;
pub(super) struct Record {pub key:String,pub declaration:Declaration,field:Option<&'static str>,domain:&'static str,table:&'static str,record:String}
pub(super) fn get(namespace:&str)->Option<Record>{
 let(key,defaults,schema,field,domain,table,record)=match namespace{
  "mono.ui-layout.panel"=>("layout.libraryPanelWidth".into(),json!({"width":null}),json!({"type":"object","additionalProperties":false,"properties":{"width":{"type":["number","null"]}}}),Some("width"),"layout","settings","library-panel-width".into()),
  "mono.desktop-lyrics"=>("desktop-lyrics.appearance".into(),json!({"locked":false,"scale":1.0,"opacity":1.0,"style":"floating"}),json!({"type":"object","additionalProperties":false,"properties":{"locked":{"type":"boolean"},"scale":{"type":"number","minimum":0.75,"maximum":1.5},"opacity":{"type":"number","minimum":0.2,"maximum":1.0},"style":{"type":"string"}}}),None,"desktop-lyrics","settings","appearance".into()),
  "mono.desktop-lyrics.position"=>("desktopLyrics.position".into(),json!({}),json!({"type":"object","additionalProperties":false,"properties":{"x":{"type":"number"},"y":{"type":"number"}}}),None,"desktop-lyrics","settings","position".into()),
  "mono.lyrics-renderer"=>("lyrics-renderer.host".into(),json!({}),json!({"type":"object","additionalProperties":false,"properties":{"rendererId":{"type":"string","minLength":1,"maxLength":128}}}),None,"lyrics-renderer","settings","selection".into()),
  _ if namespace.starts_with("mono.lyrics-appearance.")=>{let id=namespace.strip_prefix("mono.lyrics-appearance.")?;let key=appearance_key(id)?;(key,json!({}),serde_json::from_slice(include_bytes!("../../../../mono-web/src/plugins/lyrics-renderers/appearance.schema.json")).expect("compiled lyrics appearance schema"),None,"lyrics-renderer","appearances",id.into())},
  _=>{let id=namespace.strip_prefix("mono.lyrics-renderer.config.")?;if id.is_empty()||id.len()>128||!id.bytes().all(|b|b.is_ascii_alphanumeric()||b"._-".contains(&b)){return None;}(format!("lyrics.renderer.{id}"),json!({}),json!({"type":"object"}),None,"lyrics-renderer","configs",id.into())}
 };
 Some(Record{key,declaration:Declaration::new(defaults,&schema).expect("compiled record declaration"),field,domain,table,record})
}
impl Record{
 pub fn read(&self,stored:Option<Value>)->Result<Value>{let stored=stored.map(|value|if let Some(field)=self.field{json!({field:value})}else{value});self.declaration.read(stored)}
 pub fn stored(&self,value:&Value)->Result<Value>{let result=if let Some(field)=self.field{value[field].clone()}else{value.clone()};super::super::storage::application::records::validate_value(self.domain,self.table,&self.record,&result).map_err(|message|HostError::invalid(message))?;Ok(result)}
}





































