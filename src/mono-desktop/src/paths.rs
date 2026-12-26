use std::{path::{Path,PathBuf},sync::OnceLock};
use tauri::{Manager,Runtime,WebviewWindowBuilder,utils::config::WindowConfig};
static PORTABLE:OnceLock<PathBuf>=OnceLock::new();
pub(crate) fn discover()->Option<PathBuf>{
    let candidate=if cfg!(debug_assertions){Path::new(env!("CARGO_MANIFEST_DIR")).parent()?.parent()?.join("data").join("com.local.mono-player")}else{std::env::current_exe().ok()?.parent()?.join("data")};
    let marker=candidate.join(".mono-player-v1");
    if !marker.is_file(){return None;}
    Some(candidate)
}
pub(crate) fn pin(){if let Some(root)=discover(){let _=PORTABLE.set(root);}}
pub(crate) fn webview<R:Runtime,M:Manager<R>>(builder:WebviewWindowBuilder<'_,R,M>)->WebviewWindowBuilder<'_,R,M>{match PORTABLE.get(){Some(root)=>builder.data_directory(root.join("webview")),None=>builder}}
pub(crate) fn defer_windows(config:&mut tauri::Config)->Vec<WindowConfig>{config.app.windows.iter_mut().filter(|w|w.create).map(|w|{let copy=w.clone();w.create=false;copy}).collect()}
