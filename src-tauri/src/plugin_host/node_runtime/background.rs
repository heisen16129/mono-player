use crate::plugin_host::{commands::HostState,gateway::Binding,repository,requests::Deadline};
use crate::models::plugin_host::{ErrorCode,HostError,Result,Runtime,ModuleManifest,ServiceMode};
use std::path::Path;
use crate::plugin_host::storage::{domain::package_catalog,sqlite::Control};
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Background runtime is unavailable")}
fn supports_node_module(module:&ModuleManifest)->bool{
 if module.runtime!=Runtime::Node || module.provides.is_empty(){return false;}
 if module.service_mode==Some(ServiceMode::Generic){return module.provides.len()<=32;}
 module.provides.len()<=3 && module.provides.iter().filter(|export|export.version=="3.0.0").count()<=1
  && module.provides.iter().filter(|export|export.version=="1.0.0" && export.service_id.ends_with(".lyrics")).count()<=1
  && module.provides.iter().filter(|export|export.version=="1.0.0" && export.service_id.ends_with(".covers")).count()<=1
  && module.provides.iter().all(|export|export.version=="3.0.0" || (export.version=="1.0.0" && (export.service_id.ends_with(".lyrics") || export.service_id.ends_with(".covers"))))
}
pub(crate) fn validate_node_package(package:repository::Package,revision:&str)->Result<repository::Package>{
 if package.revision!=revision{return Err(HostError::new(ErrorCode::Conflict,"Plugin package revision changed"));}
 let module=package.manifest.modules.iter().find(|module|supports_node_module(module)).ok_or_else(||HostError::new(ErrorCode::Unsupported,"Node services require a standard source contract or explicit generic mode"))?;
 super::admission::validate(&package,&module.id)?;
 Ok(package)
}
pub(crate) fn validate_node_domain(state:&HostState,id:&str,revision:&str,deadline:Deadline)->Result<repository::Package>{
 if id.starts_with("mono."){return Err(HostError::new(ErrorCode::PermissionDenied,"Compiled plugins use their own activation"));}
 let domains=state.domains.as_ref().ok_or_else(unavailable)?;
 let package=package_catalog::get_wait(domains,id,&Control::new(deadline))?.ok_or_else(||HostError::new(ErrorCode::NotFound,"Plugin package is not installed"))?;
 validate_node_package(package,revision)
}
pub(crate) fn node_authorized_domain(state:&HostState,id:&str,revision:&str,deadline:Deadline)->Result<bool>{
 let domains=state.domains.as_ref().ok_or_else(unavailable)?;
 let package=package_catalog::get_wait(domains,id,&Control::new(deadline))?;
 Ok(package.is_some_and(|package|validate_node_package(package,revision).is_ok()))
}
fn prepare_node(state:&HostState,packages:&Path,id:&str,revision:&str,deadline:Deadline)->Result<super::admission::PreparedNode>{
 let package=validate_node_domain(state,id,revision,deadline)?;
 let module=package.manifest.modules.iter().find(|module|module.runtime==Runtime::Node).expect("validated Node module").id.clone();
 super::admission::prepare_package(package,packages,id,&module)
}
pub(crate) fn start_node(state:&HostState,packages:&Path,cache:&Path,assets:&super::assets::Assets,id:&str,revision:&str,deadline:Deadline)->Result<Binding>{
 let prepared=prepare_node(state,packages,id,revision,deadline)?;
 crate::plugin_host::storage_files::local::create_dir_all(cache).map_err(|_|unavailable())?;
 if prepared.manifest.modules.iter().any(|module|module.id==prepared.module_id && module.service_mode==Some(ServiceMode::Generic)){
  return super::activation::activate_generic(state,assets,prepared,cache,deadline);
 }
 let exports=prepared.exports.clone();let policies=exports.iter().map(|export|(export.service_id.clone(),if export.version=="3.0.0"{crate::plugin_host::remote::music::method_policy()}else if export.service_id.ends_with(".covers"){crate::plugin_host::remote::covers::method_policy()}else{crate::plugin_host::remote::lyrics::method_policy()})).collect();
 let binding=super::activation::activate_prepared(state,assets,prepared,cache,&policies,deadline)?;
 let valid=state.remote_services.lock().map(|registry|exports.iter().all(|export|if export.version=="3.0.0"{registry.standard_music_binding(&binding,&export.service_id)}else if export.service_id.ends_with(".covers"){registry.standard_cover_binding(&binding,&export.service_id)}else{registry.standard_lyrics_binding(&binding,&export.service_id)})).map_err(|_|unavailable());if !matches!(valid,Ok(true)){let _=state.node_runtime.stop(&binding);return Err(valid.err().unwrap_or_else(||HostError::new(ErrorCode::Unsupported,"Node metadata must match its standard source contracts")));}Ok(binding)
}
pub(crate) fn stop(state:&HostState,id:&str,instance_id:&str,revision:&str)->Result<bool>{
 if id.starts_with("mono."){return Err(HostError::new(ErrorCode::PermissionDenied,"Compiled plugins use their own lifecycle"));}
 let binding={let life=state.lifecycle.lock().map_err(|_|unavailable())?;let instance=life.snapshot().into_iter().find(|instance|instance.plugin_id==id && instance.instance_id==instance_id && instance.revision==revision && instance.host_owned).ok_or_else(||HostError::new(ErrorCode::PluginDisabled,"Background instance is no longer current"))?;Binding{plugin_id:instance.plugin_id,instance_id:instance.instance_id,revision:instance.revision}};
 state.node_runtime.stop(&binding)
}

