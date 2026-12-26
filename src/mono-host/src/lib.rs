//! Independent Mono domain and runtime infrastructure, without a Tauri app.
pub mod runtime;
macro_rules! eprintln { ($($arg:tt)*) => { $crate::plugin_host::runtime_log::terminal_line(true, module_path!(), format_args!($($arg)*)) }; }
pub mod plugin_host;
mod database;
pub mod identifiers;
pub mod paths;
pub mod track_mix_format;
pub mod models;
pub mod identity;
pub mod cover_display;
pub mod manifest;
pub mod config_schema;
pub use mono_ipc_protocol::remote_schema;
pub mod dependencies;
pub mod lifecycle;
pub mod presentation;
pub mod remote_contracts;
pub mod workers;
#[cfg(windows)]
pub mod local_ipc;
pub mod context;
pub mod api_response;
pub mod app_error;

mod frontend_assets { include!(concat!(env!("OUT_DIR"),"/frontend_assets.rs")); }

mod application;
#[cfg(windows)]mod headless;
#[cfg(windows)]pub fn run_headless(args:&[String])->Result<(),String>{headless::run_headless(args).map_err(|e|e.to_string())}

