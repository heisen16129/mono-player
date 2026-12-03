use super::gateway::Binding;
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use std::{collections::BTreeMap,sync::Mutex};
pub(super) const MAX_BACKGROUND_RUNTIMES: usize = 8;
#[derive(Default)]pub(crate) struct Quota(Mutex<BTreeMap<String,Binding>>);
impl Quota{
 pub(crate) fn reserve(&self,binding:&Binding)->Result<()>{let mut entries=self.0.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Runtime quota is unavailable"))?;if entries.contains_key(&binding.plugin_id){return Err(HostError::new(ErrorCode::Conflict,"Plugin background is already running or stopping"));}if entries.len()>=MAX_BACKGROUND_RUNTIMES{return Err(HostError::new(ErrorCode::Conflict,format!("后台插件已达到上限（{MAX_BACKGROUND_RUNTIMES} 个），请停用不需要的插件后重试")));}entries.insert(binding.plugin_id.clone(),binding.clone());Ok(())}
 pub(crate) fn release(&self,binding:&Binding)->Result<()>{let mut entries=self.0.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Runtime quota is unavailable"))?;if entries.get(&binding.plugin_id).is_some_and(|value|value.instance_id==binding.instance_id && value.revision==binding.revision){entries.remove(&binding.plugin_id);}Ok(())}
}

