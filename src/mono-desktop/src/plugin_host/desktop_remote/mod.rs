pub(crate) mod tray;pub(crate) mod desktop_window;pub(crate) mod platform;
pub(crate) fn emit_main_view_requested(app:&tauri::AppHandle){crate::plugins::tray::main_view_requested(app);}
