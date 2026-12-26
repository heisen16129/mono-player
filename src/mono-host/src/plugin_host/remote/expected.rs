use serde::Deserialize;
use crate::{identity::Binding,models::plugin_host::{Result,HostError,ErrorCode}};
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ExpectedProvider{plugin_id:String,instance_id:String,revision:String}
impl ExpectedProvider {
 pub fn check(&self,binding:&Binding)->Result<()>{
  if self.plugin_id!=binding.plugin_id || self.instance_id!=binding.instance_id || self.revision!=binding.revision {
   return Err(HostError::new(ErrorCode::PluginDisabled,"Remote provider identity changed"));
  }
  Ok(())
 }
}
