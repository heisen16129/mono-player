use serde_json::{json,Value};use crate::ipc::invoke;use tauri::WebviewWindow;
#[tauri::command]pub(crate) async fn plugin_host_reload_begin(window:WebviewWindow,instances:Value)->crate::wire_types::Result<Value>{invoke(window,"reload/begin",json!({"instances":instances})).await}
#[tauri::command]pub(crate) async fn plugin_host_reload_commit(window:WebviewWindow,token:String)->crate::wire_types::Result<Value>{invoke(window,"reload/commit",json!({"token":token})).await}
#[tauri::command]pub(crate) async fn plugin_host_reload_cancel(window:WebviewWindow,token:String)->crate::wire_types::Result<Value>{invoke(window,"reload/cancel",json!({"token":token})).await}
