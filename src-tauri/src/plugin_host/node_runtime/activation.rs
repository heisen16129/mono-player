use super::{admission::PreparedNode,assets::Assets,registry::Policies};
use crate::{models::plugin_host::{DesiredState,ErrorCode,HostError,Result},plugin_host::{commands::HostState,gateway::Binding,requests::Deadline,storage::{domain::package_catalog,sqlite::Control}}};
use std::{path::Path,sync::atomic::Ordering};
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Node activation is unavailable")}
fn changed()->HostError{HostError::new(ErrorCode::PermissionDenied,"Node authorization changed before activation")}
enum PolicySource<'a> { Compiled(&'a Policies, &'a Policies), Generic }

pub(crate) fn activate_prepared(state:&HostState,assets:&Assets,prepared:PreparedNode,cache:&Path,policies:&Policies,deadline:Deadline)->Result<Binding>{
 activate_prepared_with_events(state,assets,prepared,cache,policies,&Policies::new(),deadline)
}
pub(crate) fn activate_prepared_with_events(state:&HostState,assets:&Assets,prepared:PreparedNode,cache:&Path,policies:&Policies,event_policies:&Policies,deadline:Deadline)->Result<Binding>{
 deadline.check()?;
 if event_policies.len()>prepared.exports.len() || event_policies.iter().any(|(id,topics)|!prepared.exports.iter().any(|export|export.service_id==*id) || topics.len()>32 || topics.values().any(|permissions|permissions.is_empty() || permissions.len()>32 || permissions.iter().any(|p|!crate::plugin_host::manifest::valid_name(p)))){return Err(HostError::new(ErrorCode::PermissionDenied,"Node events require a compiled host access policy"));}
 if policies.len()!=prepared.exports.len() || prepared.exports.iter().any(|export|!policies.get(&export.service_id).is_some_and(|methods|!methods.is_empty() && methods.len()<=64 && methods.values().all(|permissions|!permissions.is_empty() && permissions.len()<=32 && permissions.iter().all(|permission|crate::plugin_host::manifest::valid_name(permission))))){return Err(HostError::new(ErrorCode::PermissionDenied,"Node service requires a compiled host access policy"));}
 activate_inner(state,assets,prepared,cache,PolicySource::Compiled(policies,event_policies),deadline)
}

pub(crate) fn activate_generic(state:&HostState,assets:&Assets,prepared:PreparedNode,cache:&Path,deadline:Deadline)->Result<Binding>{
 if !prepared.manifest.modules.iter().any(|module|module.id==prepared.module_id && module.service_mode==Some(crate::models::plugin_host::ServiceMode::Generic)) {
  return Err(HostError::new(ErrorCode::PermissionDenied,"Generic service activation requires explicit opt-in"));
 }
 activate_inner(state,assets,prepared,cache,PolicySource::Generic,deadline)
}

fn activate_inner(state:&HostState,assets:&Assets,prepared:PreparedNode,cache:&Path,policy:PolicySource<'_>,deadline:Deadline)->Result<Binding>{
 deadline.check()?;
 let module=prepared.module_id.clone();
 let exports=prepared.exports.clone();
 let grants=prepared.grants.clone();
 let binding={
  let _gate=state.catalog.lock().map_err(|_|unavailable())?;
  let mut lifecycle=state.lifecycle.lock().map_err(|_|unavailable())?;
  let current=package_catalog::get(state.domains.as_ref().ok_or_else(unavailable)?,&prepared.plugin_id,&Control::new(deadline))?.ok_or_else(changed)?;
  if current.revision!=prepared.revision || current.manifest!=prepared.manifest || current.trust!=prepared.trust || current.grants!=prepared.grants || current.desired!=DesiredState::Enabled || current.data_version!=current.manifest.data_version{return Err(changed());}
  deadline.check()?;let instance=lifecycle.start_background(&prepared.plugin_id,&prepared.revision,prepared.grants.iter().cloned().collect())?;
  Binding{plugin_id:instance.plugin_id,instance_id:instance.instance_id,revision:instance.revision}
 };
 let result=(||{
  // Catalog and lifecycle guards are gone before staging or executing code.
  let services=state.node_runtime.start(assets,prepared,cache,binding.clone(),deadline)?;
  let generated;
  let (policies,event_policies)=match policy {
   PolicySource::Compiled(methods,events)=>(methods,events),
   PolicySource::Generic=>{generated=crate::plugin_host::remote::generic::policies(&services,&exports)?;(&generated.0,&generated.1)}
  };
  let storage=state.catalog.lock().map_err(|_|unavailable())?;let mut lifecycle=state.lifecycle.lock().map_err(|_|unavailable())?;
  deadline.check()?;super::lifecycle::lease(&lifecycle)?;
  let db=storage.as_ref().ok_or_else(unavailable)?;
  let current=package_catalog::get(db,&binding.plugin_id,&Control::new(deadline))?.ok_or_else(changed)?;
  if state.third_party_startup.is_closing() || current.revision!=binding.revision || current.grants!=grants || current.desired!=DesiredState::Enabled
   || current.data_version!=current.manifest.data_version{return Err(changed());}
  let mut registry=state.remote_services.lock().map_err(|_|unavailable())?;
  lifecycle.ready(&binding.plugin_id,&binding.instance_id)?;
  if let Err(error)=registry.publish_with_events(db,&lifecycle,&binding,&module,&services,policies,event_policies){
   let _=lifecycle.failed(&binding.plugin_id,&binding.instance_id);return Err(error);
  }
  drop(registry);drop(lifecycle);drop(storage);
  state.node_runtime.published();
  Ok(binding.clone())
 })();
 if result.is_err(){
  let _=state.node_runtime.stop(&binding);
  // A rejected reservation has not spawned a process. Retire it atomically;
  // started processes remain owned by the supervisor until confirmed reaped.
  if let Ok(mut lifecycle)=state.lifecycle.lock(){let unstarted=lifecycle.snapshot().iter().any(|instance|instance.instance_id==binding.instance_id && !instance.runtime_started.load(Ordering::Acquire));if unstarted{let _=lifecycle.failed(&binding.plugin_id,&binding.instance_id);let _=lifecycle.stopped(&binding.plugin_id,&binding.instance_id);}}
 }
 result
}

