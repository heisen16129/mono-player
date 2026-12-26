use crate::wire_types::{ErrorCode, HostError, Result as NativeResult};
use serde::Serialize;
use tauri::{ipc::Channel, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

#[derive(Default)]
pub(crate) struct UpdateState(Mutex<Pending>);
#[derive(Default)]
struct Pending { update: Option<Update>, bytes: Option<Vec<u8>> }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status { current_version: String, version: Option<String>, notes: Option<String> }
#[derive(Clone, Serialize)]
pub(crate) struct Progress { received: u64, total: Option<u64> }

#[tauri::command]
pub(crate) async fn app_update_check(app: tauri::AppHandle) -> NativeResult<Status> {
    let state = app.state::<UpdateState>();
    let mut pending = state.0.try_lock().map_err(|_| HostError::new(ErrorCode::Conflict, "更新任务正在进行"))?;
    let shutdown_app = app.clone();
    let update = app.updater_builder()
        .timeout(std::time::Duration::from_secs(600))
        .on_before_exit(move || crate::ipc::shutdown(&shutdown_app))
        .build().map_err(|e| HostError::from(e.to_string()))?
        .check().await.map_err(|e| HostError::from(e.to_string()))?;
    let status = Status { current_version: app.package_info().version.to_string(), version: update.as_ref().map(|u| u.version.clone()), notes: update.as_ref().and_then(|u| u.body.clone()) };
    *pending = Pending { update, bytes: None };
    Ok(status)
}

#[tauri::command]
pub(crate) async fn app_update_download(app: tauri::AppHandle, progress: Channel<Progress>) -> NativeResult<()> {
    let state = app.state::<UpdateState>();
    let mut pending = state.0.try_lock().map_err(|_| HostError::new(ErrorCode::Conflict, "更新任务正在进行"))?;
    let update = pending.update.as_ref().ok_or_else(|| HostError::new(ErrorCode::Conflict, "请先检查更新"))?;
    let mut received = 0;
    let bytes = update.download(|length, total| {
        received += length as u64;
        let _ = progress.send(Progress { received, total });
    }, || {}).await.map_err(|e| HostError::from(e.to_string()))?;
    pending.bytes = Some(bytes);
    Ok(())
}

#[tauri::command]
pub(crate) async fn app_update_install(app: tauri::AppHandle) -> NativeResult<()> {
    let state = app.state::<UpdateState>();
    let pending = state.0.try_lock().map_err(|_| HostError::new(ErrorCode::Conflict, "更新任务正在进行"))?;
    let update = pending.update.as_ref().ok_or_else(|| HostError::new(ErrorCode::Conflict, "请先检查更新"))?;
    let bytes = pending.bytes.as_ref().ok_or_else(|| HostError::new(ErrorCode::Conflict, "请先下载更新"))?;
    update.install(bytes).map_err(|e| HostError::from(e.to_string()))?;
    app.restart();
}
