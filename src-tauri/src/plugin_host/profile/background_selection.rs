//! Persist manual Node background choices in the active profile.
use super::{Document, NodeEntry, ProfileCatalog, ProfileFiles};
use crate::{models::plugin_host::{ErrorCode, HostError, Result}, plugin_host::commands::HostState};
use tauri::Manager;

pub(crate) fn update<T>(app: &tauri::AppHandle, state: &HostState, id: &str, revision: &str,
    enabled: bool, action: impl FnOnce() -> Result<T>, rollback: impl FnOnce(&T)) -> Result<T> {
    // Serialize the choice with profile switching and configuration writes.
    let mut active = state.active_profile.lock().map_err(|_| unavailable())?;
    let root = app.path().app_data_dir().map_err(|_| unavailable())?;
    let catalog = ProfileCatalog::new(root);
    let files: ProfileFiles = catalog.files(&active.current(&catalog)?)?;
    let mut document: Document = files.read()?;
    let domains = state.domains.as_ref().ok_or_else(unavailable)?;
    let current = super::resolve(&files, domains, state.packages_root.as_deref(), document.clone())?;
    if let Some(entry) = document.nodes.iter_mut().find(|entry| entry.id == id) {
        entry.revision = revision.into();
        entry.disabled = !enabled;
    } else if current.nodes.iter().any(|entry| entry.id == id) {
        let matches = current.nodes.iter().any(|entry| entry.id == id && entry.revision == revision && entry.disabled != enabled);
        if !matches { return Err(HostError::new(ErrorCode::Conflict, "Background selection is owned by an Include or bundle; edit its configuration")); }
    } else {
        document.nodes.push(NodeEntry { id: id.into(), revision: revision.into(), disabled: !enabled });
    }
    // Validate the complete candidate before changing the running process.
    let next = super::resolve(&files, domains, state.packages_root.as_deref(), document.clone())?;
    let result = action()?;
    if let Err(error) = files.write(&document) {
        rollback(&result);
        return Err(error);
    }
    super::reload::acknowledge_background_selection(&mut active, &current, next);
    Ok(result)
}
fn unavailable() -> HostError { HostError::new(ErrorCode::ServiceUnavailable, "Background profile selection is unavailable") }
