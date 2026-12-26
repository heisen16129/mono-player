use serde_json::{json,Value};use crate::ipc::invoke;use tauri::WebviewWindow;
#[tauri::command]pub(crate) async fn plugin_host_profile_read(window:WebviewWindow,name:Option<String>)->crate::wire_types::Result<Value>{invoke(window,"profile/read",json!({"name":name})).await}
#[tauri::command]pub(crate) async fn plugin_host_profile_save(window:WebviewWindow,content:String,name:Option<String>)->crate::wire_types::Result<Value>{invoke(window,"profile/save",json!({"content":content,"name":name})).await}
