use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{gateway::Binding,lifecycle::Lifecycle}};
use crate::plugin_host::{storage::{domain::{Domains,package_catalog},sqlite::Control},requests::Deadline};
pub(crate) use crate::plugin_host::repository::operations::{Journal,Writer};

pub(crate) fn authorize(domains:&Domains,life:&Lifecycle,binding:&Binding,module:&str,permission:&str)->Result<()> {
    let instance=life.authorize(&binding.plugin_id,&binding.instance_id,Some(permission))?;
    if instance.revision!=binding.revision{return Err(HostError::new(ErrorCode::PluginDisabled,"Operation owner revision changed"));}
    let package=package_catalog::get(domains,&binding.plugin_id,&Control::new(Deadline::after(std::time::Duration::from_secs(1))))?.ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Durable operation history is unavailable"))?;
    if package.revision!=binding.revision || package.desired!=crate::models::plugin_host::DesiredState::Enabled
        || package.data_version!=package.manifest.data_version || !package.manifest.permissions.iter().any(|grant|grant==permission) || !package.grants.iter().any(|grant|grant==permission)
        || !package.manifest.modules.iter().any(|item|item.id==module && item.runtime==crate::models::plugin_host::Runtime::IsolatedWeb){
        return Err(HostError::new(ErrorCode::PermissionDenied,"Operation history access is not authorized"));
    }
    Ok(())
}
