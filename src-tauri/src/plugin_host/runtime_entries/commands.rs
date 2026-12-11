use super::{snapshot, RuntimeEntry};
use crate::{models::plugin_host::{ErrorCode, HostError, Result}, plugin_host::{commands::HostState, profile::ProfileCatalog,storage::{domain::package_catalog,sqlite::Control},requests::Deadline}};
use tauri::Manager;


pub(crate) fn read(app: &tauri::AppHandle, state: &HostState) -> Result<Vec<RuntimeEntry>> {
    let root = crate::paths::data(app.path()).map_err(|_| HostError::new(ErrorCode::Internal, "Application data directory unavailable"))?;
    let catalog=ProfileCatalog::new(root);
    let active=state.active_profile.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Profile state is unavailable"))?;
    let files=catalog.files(&active.current(&catalog)?)?;
    let domains=state.domains.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery"))?;
    let document=files.read_document()?;
    let profile = crate::plugin_host::profile::resolve(&files, domains, state.packages_root.as_deref(), document)?;
    let lifecycle = state.lifecycle.lock().map_err(|_| HostError::new(ErrorCode::Internal, "Host state is unavailable"))?;
    snapshot(package_catalog::list(domains,&Control::new(Deadline::after(std::time::Duration::from_secs(5))))?, lifecycle.snapshot(), &profile)
}
