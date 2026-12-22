use super::{commands::{main_window, HostState}, trusted_ui};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use tauri::{Manager, State, WebviewWindow};

pub(crate) fn admit(
    state: &HostState, plugin_id: &str, module_id: &str, package_revision: &str, owner: Option<&str>,
) -> Result<trusted_ui::Admission> {
    let root = state.packages_root.as_ref().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "UI package storage is unavailable"))?;
    let storage = state.catalog.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI storage is unavailable"))?;
    let db = storage.as_ref().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "UI storage requires recovery"))?;
    let prepared = trusted_ui::prepare(db, root, plugin_id, module_id, package_revision)?;
    let mut lifecycle = state.lifecycle.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI lifecycle is unavailable"))?;
    let mut registry = state.trusted_ui.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI resources are unavailable"))?;
    registry.start_with_owner(&mut lifecycle, prepared, owner)
}

pub(crate) fn read(
    state: &HostState, plugin_id: &str, instance_id: &str, package_revision: &str, module_id: &str, name: &str, owner: Option<&str>,
) -> Result<Vec<u8>> {
    let storage = state.catalog.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI storage is unavailable"))?;
    let db = storage.as_ref().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "UI storage requires recovery"))?;
    let lifecycle = state.lifecycle.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI lifecycle is unavailable"))?;
    let instance = lifecycle.authorize(plugin_id, instance_id, Some(trusted_ui::EXECUTE))?;
    if instance.owner.as_deref() != owner {
        return Err(HostError::new(ErrorCode::PermissionDenied, "Caller does not own this Client instance"));
    }
    let registry = state.trusted_ui.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI resources are unavailable"))?;
    registry.read(db, &lifecycle, plugin_id, instance_id, package_revision, module_id, name)
}

#[tauri::command]
pub(crate) async fn plugin_host_admit_ui(window: WebviewWindow, plugin_id: String, module_id: String, package_revision: String) -> Result<trusted_ui::Admission> {
    main_window(&window)?;
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        admit(&app.state::<HostState>(), &plugin_id, &module_id, &package_revision, None)
    }).await.map_err(|_| HostError::new(ErrorCode::Internal, "UI admission task failed"))?
}

#[tauri::command]
pub(crate) fn plugin_host_read_ui(window: WebviewWindow, state: State<'_, HostState>, plugin_id: String, instance_id: String, package_revision: String, module_id: String, name: String) -> Result<Vec<u8>> {
    main_window(&window)?;
    read(&state, &plugin_id, &instance_id, &package_revision, &module_id, &name, None)
}
