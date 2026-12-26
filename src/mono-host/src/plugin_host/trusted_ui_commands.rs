use super::{commands::HostState, trusted_ui};
use crate::models::plugin_host::{ErrorCode, HostError, Result};


pub fn admit(
    state: &HostState, plugin_id: &str, module_id: &str, package_revision: &str, owner: Option<&str>, window:Option<&str>,
) -> Result<trusted_ui::Admission> {
    let root = state.packages_root.as_ref().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "UI package storage is unavailable"))?;
    let storage = state.catalog.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI storage is unavailable"))?;
    let db = storage.as_ref().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "UI storage requires recovery"))?;
    let prepared = trusted_ui::prepare(db, root, plugin_id, module_id, package_revision)?;
    let mut lifecycle = state.lifecycle.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI lifecycle is unavailable"))?;
    let mut registry = state.trusted_ui.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI resources are unavailable"))?;
    registry.start_with_owner(&mut lifecycle, prepared, owner,window)
}

pub fn read(
    state: &HostState, plugin_id: &str, instance_id: &str, package_revision: &str, module_id: &str, name: &str, owner: Option<&str>, window:Option<&str>,
) -> Result<Vec<u8>> {
    let storage = state.catalog.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI storage is unavailable"))?;
    let db = storage.as_ref().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "UI storage requires recovery"))?;
    let lifecycle = state.lifecycle.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI lifecycle is unavailable"))?;
    let instance = lifecycle.authorize(plugin_id, instance_id, Some(trusted_ui::EXECUTE))?;
    if instance.owner.as_deref() != owner || instance.window_id.as_deref()!=window {
        return Err(HostError::new(ErrorCode::PermissionDenied, "Caller does not own this Client instance"));
    }
    let registry = state.trusted_ui.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI resources are unavailable"))?;
    registry.read(db, &lifecycle, plugin_id, instance_id, package_revision, module_id, name)
}

