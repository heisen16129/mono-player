use super::{commands::{main_window, HostState}, trusted_ui};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use tauri::{Manager, State, WebviewWindow};

#[tauri::command]
pub(crate) async fn plugin_host_admit_ui(window: WebviewWindow, plugin_id: String, module_id: String) -> Result<trusted_ui::Admission> {
    main_window(&window)?;
    let app = window.app_handle().clone();
    let root = app.state::<HostState>().packages_root.clone().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "UI package storage is unavailable"))?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<HostState>();
        let storage = state.catalog.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI storage is unavailable"))?;
        let db = storage.as_ref().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "UI storage requires recovery"))?;
        let prepared = trusted_ui::prepare(db, &root, &plugin_id, &module_id)?;
        let mut lifecycle = state.lifecycle.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI lifecycle is unavailable"))?;
        let mut registry = state.trusted_ui.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI resources are unavailable"))?;
        registry.start(&mut lifecycle, prepared)
    }).await.map_err(|_| HostError::new(ErrorCode::Internal, "UI admission task failed"))?
}

#[tauri::command]
pub(crate) fn plugin_host_read_ui(window: WebviewWindow, state: State<'_, HostState>, plugin_id: String, instance_id: String, package_revision: String, module_id: String, name: String) -> Result<Vec<u8>> {
    main_window(&window)?;
    let storage = state.catalog.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI storage is unavailable"))?;
    let db = storage.as_ref().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "UI storage requires recovery"))?;
    let lifecycle = state.lifecycle.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI lifecycle is unavailable"))?;
    let registry = state.trusted_ui.lock().map_err(|_| HostError::new(ErrorCode::Internal, "UI resources are unavailable"))?;
    registry.read(db, &lifecycle, &plugin_id, &instance_id, &package_revision, &module_id, &name)
}
