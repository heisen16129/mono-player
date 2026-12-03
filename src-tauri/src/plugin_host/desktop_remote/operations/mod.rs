use crate::models::plugin_host::{Request, Result};
use serde_json::Value;
pub(crate) mod desktop_publish;
pub(crate) mod desktop_service;
pub(crate) mod desktop_window;

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    crate::plugin_host::desktop_remote::operations::desktop_service::dispatch(app,request,context)
}
