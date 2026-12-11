use super::{Profile, ProfileCatalog};
use crate::{models::plugin_host::{ErrorCode, HostError, Result}, plugin_host::commands::HostState};
use tauri::{Manager, State, WebviewWindow};

fn main(window: &WebviewWindow) -> Result<ProfileCatalog> {
    if window.label() != "main" { return Err(HostError::new(ErrorCode::PermissionDenied, "Only the main window can manage profiles")); }
    let root = crate::paths::data(window.app_handle().path()).map_err(|_| HostError::new(ErrorCode::Internal, "Application data directory unavailable"))?;
    Ok(ProfileCatalog::new(root))
}
fn unavailable()->HostError {HostError::new(ErrorCode::ServiceUnavailable,"Profile state is unavailable")}

#[tauri::command]
pub(crate) fn plugin_host_profile_read(window: WebviewWindow, state: State<'_, HostState>, name:Option<String>) -> Result<Profile> {
    let catalog=main(&window)?;
    let active=state.active_profile.lock().map_err(|_|unavailable())?;
    let name=match name {Some(name)=>name,None=>active.current(&catalog)?};
    let db=state.domains.as_ref().ok_or_else(unavailable)?;
    let files=catalog.files(&name)?;
    let document=files.read_document()?;
    super::resolve(&files, db, state.packages_root.as_deref(), document)
}

#[tauri::command]
pub(crate) fn plugin_host_profile_save(window: WebviewWindow, state: State<'_, HostState>, content: String, name:Option<String>) -> Result<Profile> {
    let catalog=main(&window)?;
    let active=state.active_profile.lock().map_err(|_|unavailable())?;
    let name=match name {Some(name)=>name,None=>active.current(&catalog)?};
    let files=catalog.files(&name)?;
    // Saving cannot silently create a different profile due to a typo.
    files.ensure_exists()?;
    let db=state.domains.as_ref().ok_or_else(unavailable)?;
    let profile=super::save(&files, db, state.packages_root.as_deref(), &content)?;
    drop(active);
    crate::plugin_host::runtime_entries::changed(window.app_handle());
    Ok(profile)
}

