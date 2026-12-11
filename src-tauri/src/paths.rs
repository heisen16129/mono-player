//! Decide once, before any window or database opens.
use std::{
    path::{Path, PathBuf},
    sync::OnceLock,
};
use tauri::{
    path::PathResolver, utils::config::WindowConfig, Manager, Runtime, WebviewWindowBuilder,
};

#[cfg(windows)]
mod migration;

static PORTABLE: OnceLock<PathBuf> = OnceLock::new();

pub(crate) fn portable() -> Option<&'static Path> {
    PORTABLE.get().map(PathBuf::as_path)
}

pub(crate) fn data<R: Runtime>(paths: &PathResolver<R>) -> tauri::Result<PathBuf> {
    portable().map_or_else(|| paths.app_data_dir(), |root| Ok(root.to_owned()))
}

pub(crate) fn cache<R: Runtime>(paths: &PathResolver<R>) -> tauri::Result<PathBuf> {
    portable().map_or_else(|| paths.app_cache_dir(), |root| Ok(root.join("cache")))
}

pub(crate) fn database(root: &Path) -> PathBuf {
    if portable() == Some(root) {
        root.join("database")
    } else {
        root.to_owned()
    }
}

// Tauri 2.8 only exposes the WebView2 data directory on the window builder.
pub(crate) fn defer_windows(config: &mut tauri::Config) -> Vec<WindowConfig> {
    if portable().is_none() {
        return Vec::new();
    }
    config
        .app
        .windows
        .iter_mut()
        .filter(|w| w.create)
        .map(|w| {
            let window = w.clone();
            w.create = false;
            window
        })
        .collect()
}

pub(crate) fn webview<R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'_, R, M>,
) -> WebviewWindowBuilder<'_, R, M> {
    match portable() {
        Some(root) => builder.data_directory(root.join("webview")),
        None => builder,
    }
}

#[cfg(windows)]
fn notify(desktop: bool, message: &str) {
    if !desktop {
        eprintln!("Mono Player: {message}");
        return;
    }
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONWARNING, MB_OK};
    let text: Vec<_> = message.encode_utf16().chain([0]).collect();
    let title: Vec<_> = "Mono Player".encode_utf16().chain([0]).collect();
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            MB_OK | MB_ICONWARNING,
        );
    }
}

#[cfg(windows)]
pub(crate) fn prepare(id: &str, desktop: bool) -> std::io::Result<PathBuf> {
    use std::io::Error;
    let roaming = dirs::data_dir()
        .ok_or_else(|| Error::other("无法定位 Roaming 目录"))?
        .join(id);
    // Development builds live under target/, which cargo clean may remove.
    if cfg!(debug_assertions) {
        return Ok(roaming);
    }
    let exe = std::env::current_exe()?;
    let mut install = exe.parent().ok_or_else(|| Error::other("缺少程序目录"))?;
    if exe.file_stem() == Some("web_host".as_ref()) && install.ends_with("examples") {
        install = install.parent().unwrap_or(install);
    }
    let local = dirs::data_local_dir()
        .ok_or_else(|| Error::other("无法定位 Local 目录"))?
        .join(id);
    match migration::select(install, &roaming, &local)? {
        Some(root) => {
            PORTABLE
                .set(root.clone())
                .map_err(|_| Error::other("重复初始化数据目录"))?;
            return Ok(root);
        }
        None => notify(
            desktop,
            "安装目录不可写或已有其他 data 目录。本次继续使用原来的 AppData 数据目录。",
        ),
    }
    Ok(roaming)
}

#[cfg(windows)]
pub(crate) fn prepare_host(id: &str, desktop: bool) -> bool {
    if let Err(error) = prepare(id, desktop) {
        notify(
            desktop,
            &format!("无法安全打开数据目录，已停止启动。\n{error}"),
        );
        return false;
    }
    true
}
