use super::{commands::HostState,repository::Package,storage::{domain::package_catalog,sqlite::Control},requests::Deadline};
use crate::models::{plugin_host::{ErrorCode,HostError,Result},sqlite_domain::{PackageKey,PackageAuthorization}};
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery")}
fn control()->Control{Control::new(Deadline::after(std::time::Duration::from_secs(5)))}
pub(crate) fn list(state: &HostState) -> Result<Vec<Package>> {
 let mut packages = package_catalog::list(state.domains.as_ref().ok_or_else(unavailable)?, &control())?;
 packages.retain(|package| !super::retired_reporting_builtin(&package.manifest.id));
 if let Some(root) = &state.packages_root {
  packages.sort_by_cached_key(|package| {
   let archive = root.join(&package.manifest.id).join(format!("{}.mono-plugin", package.revision));
   let installed = super::storage_files::local::symlink_metadata(archive).ok()
    .filter(|metadata| metadata.is_file() && !metadata.file_type().is_symlink())
    .and_then(|metadata| metadata.created().or_else(|_| metadata.modified()).ok());
   std::cmp::Reverse(installed)
  });
 }
 Ok(packages)
}
fn external(id:&str)->Result<()>{if id.starts_with("mono."){return Err(HostError::new(ErrorCode::PermissionDenied,"Compiled builtins use their own authorization policy"));}Ok(())}
pub(crate) fn disable(state:&HostState,key:PackageKey)->Result<()>{
 external(&key.id)?;
 let mut lifecycle=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Host state is unavailable"))?;
 super::host_js::retire(state,&mut lifecycle,&key.id,&key.revision)?;
 if lifecycle.snapshot().iter().any(|instance|instance.plugin_id==key.id){return Err(HostError::new(ErrorCode::Conflict,"Close the active page before disabling its package"));}
 let paused=(key.id.clone(),key.revision.clone());
 package_catalog::disable(state.domains.as_ref().ok_or_else(unavailable)?,key,&control())?;
 state.host_js_paused.lock().map_err(|_|unavailable())?.remove(&paused);Ok(())
}
pub(crate) fn authorize(state:&HostState,input:PackageAuthorization)->Result<()>{
 external(&input.key.id)?;
 let mut lifecycle=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Host state is unavailable"))?;
 super::host_js::retire(state,&mut lifecycle,&input.key.id,&input.key.revision)?;
 if lifecycle.snapshot().iter().any(|instance|instance.plugin_id==input.key.id){return Err(HostError::new(ErrorCode::Conflict,"Stop the current instance before changing its permissions"));}
 let paused=(input.key.id.clone(),input.key.revision.clone());
 package_catalog::authorize(state.domains.as_ref().ok_or_else(unavailable)?,input,&control())?;
 state.host_js_paused.lock().map_err(|_|unavailable())?.remove(&paused);Ok(())
}
