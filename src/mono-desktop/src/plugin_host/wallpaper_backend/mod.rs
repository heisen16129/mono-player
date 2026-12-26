pub(crate) mod platform;
#[cfg(windows)]pub(crate) mod input;
pub(crate) fn emit_wallpaper(app:&tauri::AppHandle,active:bool){crate::ipc::notify(app,"wallpaper.changed",serde_json::json!(active));}
