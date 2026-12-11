//! Enabled Node packages run under host ownership, without a separate startup choice.
use crate::{models::plugin_host::{DesiredState,ErrorCode,HostError,Result,Runtime,RuntimeState},plugin_host::{node_runtime::background,commands::HostState,gateway::Binding,profile::NodeEntry,requests::Deadline,storage::{domain::package_catalog,sqlite::Control}}};
use tauri::Manager;

fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Node plugin lifecycle is unavailable")}
pub(crate) fn entries(state:&HostState,deadline:Deadline)->Result<Vec<NodeEntry>>{
 let packages=package_catalog::list(state.domains.as_ref().ok_or_else(unavailable)?,&Control::new(deadline))?;
 Ok(enabled_entries(packages))
}
fn enabled_entries(packages:Vec<crate::plugin_host::repository::Package>)->Vec<NodeEntry>{
 packages.into_iter().filter(|package|package.desired==DesiredState::Enabled && package.manifest.modules.iter().any(|module|module.runtime==Runtime::Node))
  .map(|package|NodeEntry{id:package.manifest.id,revision:package.revision,disabled:false}).collect()
}
pub(crate) fn start(app:&tauri::AppHandle,state:&HostState,id:&str,revision:&str,deadline:Deadline)->Result<Option<Binding>>{
 let package=package_catalog::get_wait(state.domains.as_ref().ok_or_else(unavailable)?,id,&Control::new(deadline))?.ok_or_else(unavailable)?;
 if package.revision!=revision{return Err(HostError::new(ErrorCode::Conflict,"Plugin package revision changed"));}
 if package.desired!=DesiredState::Enabled || !package.manifest.modules.iter().any(|module|module.runtime==Runtime::Node){return Ok(None);}
 if let Some(instance)=state.lifecycle.lock().map_err(|_|unavailable())?.snapshot().into_iter().find(|instance|instance.plugin_id==id && instance.host_owned && instance.revision==revision && instance.state==RuntimeState::Running){
  return Ok(Some(Binding{plugin_id:instance.plugin_id,instance_id:instance.instance_id,revision:instance.revision}));
 }
 stop(state,id,revision,deadline)?;
 let packages=state.packages_root.as_ref().ok_or_else(unavailable)?;
 let cache=crate::paths::cache(app.path()).map_err(|_|unavailable())?.join("plugin-node-programs");
 let assets=super::assets::Assets::for_app(app)?;
 background::start_node(state,packages,&cache,&assets,id,revision,deadline).map(Some)
}

#[cfg(test)]
mod tests {
 use super::*;
 use crate::plugin_host::{manifest::Trust,repository::Package};
 fn package(desired:DesiredState)->Package{
  Package{manifest:serde_json::from_str(include_str!("../../../../plugins/miot/manifest.json")).unwrap(),trust:Trust::Untrusted,revision:"new-revision".into(),desired,data_version:1,grants:vec!["runtime.node.execute".into()]}
 }
 #[test]
 fn node_startup_uses_enabled_catalog_revision_without_manual_selection(){
  let entries=enabled_entries(vec![package(DesiredState::Enabled)]);
  assert_eq!(entries.len(),1);assert_eq!(entries[0].revision,"new-revision");assert!(!entries[0].disabled);
  assert!(enabled_entries(vec![package(DesiredState::Disabled)]).is_empty());
  let mut package=package(DesiredState::Enabled);package.manifest.modules.retain(|module|module.runtime!=Runtime::Node);
  assert!(enabled_entries(vec![package]).is_empty());
 }
}
pub(crate) fn stop(state:&HostState,id:&str,revision:&str,deadline:Deadline)->Result<()> {
 let package=package_catalog::get_wait(state.domains.as_ref().ok_or_else(unavailable)?,id,&Control::new(deadline))?;
 let Some(package)=package else{return Ok(());};
 if package.revision!=revision{return Err(HostError::new(ErrorCode::Conflict,"Plugin package revision changed"));}
 if !package.manifest.modules.iter().any(|module|module.runtime==Runtime::Node){return Ok(());}
 loop {
  deadline.check()?;
  let instance=state.lifecycle.lock().map_err(|_|unavailable())?.snapshot().into_iter().find(|instance|instance.plugin_id==id && instance.revision==revision && instance.host_owned);
  let Some(instance)=instance else{return Ok(());};
  let binding=Binding{plugin_id:instance.plugin_id,instance_id:instance.instance_id,revision:instance.revision};
  match state.node_runtime.stop(&binding){Ok(true)=>return Ok(()),Ok(false)=>{},Err(error) if error.code==ErrorCode::PluginDisabled=>return Ok(()),Err(error)=>return Err(error)}
  std::thread::sleep(deadline.remaining().min(std::time::Duration::from_millis(10)));
 }
}
