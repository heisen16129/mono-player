use super::{commands::{main_window, HostState}, repository};
use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Result};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{Manager, WebviewWindow};

#[cfg(windows)]
static SESSION: Mutex<Option<(String, String, native::Snapshot)>> = Mutex::new(None);
const BUILTIN: &str = "mono.lyrics-wallpaper";
pub(crate) fn tray_items(app: &tauri::AppHandle) -> Vec<Value> {
    if !cfg!(windows) { return Vec::new(); }
    let state = app.state::<HostState>();
    let mut items = Vec::new();
    let active = active_plugin();
    for package in super::catalog_management::list(&state).unwrap_or_default() {
        let id = &package.manifest.id;
        if active.as_ref().is_some_and(|owner| owner != id)
            || authorize(&state, id, &package.revision).is_err() { continue; }
        let action = if active.is_some() { "exit-wallpaper" } else { "open-wallpaper" };
        if let Some(spec) = package.manifest.modules.iter().flat_map(|module| &module.ui_slots)
            .find(|spec| spec.slot == "tray.menu.items" && spec.id == action
                && spec.kind == crate::models::plugin_host::PackageSlotKind::List
                && spec.view == crate::models::plugin_host::PackageSlotView::Label)
        {
            items.push(json!({"pluginId":id,"action":action,"label":spec.label,"order":spec.order.unwrap_or(100)}));
        }
    }
    items.sort_by_key(|item| item["order"].as_i64());
    items
}

pub(crate) fn tray_action(app: &tauri::AppHandle, plugin: &str, action: &str) -> Result<()> {
    if !tray_items(app).iter().any(|item| item["pluginId"] == plugin && item["action"] == action) {
        return Err(HostError::new(ErrorCode::PermissionDenied, "Tray contribution unavailable"));
    }
    let state = app.state::<HostState>();
    let package = {
        let catalog = state.catalog.lock().map_err(|_| unavailable("Plugin catalog unavailable"))?;
        repository::get(catalog.as_ref().ok_or_else(|| unavailable("Plugin catalog unavailable"))?, plugin)?
            .ok_or_else(|| unavailable("Plugin unavailable"))?
    };
    let window = app.get_webview_window("main").ok_or_else(|| unavailable("Main window unavailable"))?;
    let operation = if action == "open-wallpaper" { "open" } else { "close" };
    change_wallpaper(window, plugin.into(), package.revision, operation.into(), None)?;
    Ok(())
}

fn unavailable(message: &str) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, message)
}

fn authorize(state: &HostState, plugin: &str, revision: &str) -> Result<()> {
    let catalog = state.catalog.lock().map_err(|_| unavailable("插件目录不可用"))?;
    let catalog = catalog.as_ref().ok_or_else(|| unavailable("插件目录不可用"))?;
    let package = repository::get(catalog, plugin)?.ok_or_else(|| unavailable("壁纸插件未安装"))?;
    let builtin = plugin == BUILTIN && package.trust == super::manifest::Trust::Builtin;
    if package.revision != revision || package.desired != DesiredState::Enabled
        || package.data_version != package.manifest.data_version
        || (!builtin && !package.manifest.modules.iter().any(|module| module.desktop_wallpaper == Some(true)))
        || !package.grants.iter().any(|grant| grant == "desktop.wallpaper.open")
    {
        return Err(HostError::new(ErrorCode::PermissionDenied, "壁纸插件未获得授权"));
    }
    Ok(())
}

pub(crate) fn restore_main(app: &tauri::AppHandle) -> Result<()> {
    restore(app, None)
}

pub(crate) fn active_plugin() -> Option<String> {
    #[cfg(windows)]
    { SESSION.lock().ok()?.as_ref().map(|(id, _, _)| id.clone()) }
    #[cfg(not(windows))]
    { None }
}

pub(crate) fn close_for(app: &tauri::AppHandle, plugin: &str, revision: &str) -> Result<()> {
    restore(app, Some((plugin, revision)))
}

fn restore(app: &tauri::AppHandle, owner: Option<(&str, &str)>) -> Result<()> {
    #[cfg(windows)]
    {
        let mut session = SESSION.lock().map_err(|_| unavailable("Wallpaper session unavailable"))?;
        if let Some((id, revision, snapshot)) = session.as_ref() {
            if owner.is_none_or(|owner| owner == (id.as_str(), revision.as_str())) {
                let window = app.get_webview_window("main").ok_or_else(|| unavailable("Main window unavailable"))?;
                native::restore(&window, snapshot)?;
                *session = None;
                super::desktop_remote::emit_wallpaper(app,false);
            }
        }
    }
    #[cfg(not(windows))]
    let _ = (app, owner);
    Ok(())
}

pub(crate) fn builtin_wallpaper(window: WebviewWindow, enabled: Option<bool>) -> Result<Value> {
    main_window(&window)?;
    if !cfg!(windows) { return Ok(json!({"supported":false,"active":false})); }
    if let Some(enabled) = enabled {
        let state = window.state::<HostState>();
        let revision = {
            let catalog = state.catalog.lock().map_err(|_| unavailable("插件目录不可用"))?;
            let package = repository::get(catalog.as_ref().ok_or_else(|| unavailable("插件目录不可用"))?, BUILTIN)?
                .filter(|package| package.trust == super::manifest::Trust::Builtin)
                .ok_or_else(|| unavailable("内置壁纸插件不可用"))?;
            package.revision
        };
        change_wallpaper(window.clone(), BUILTIN.into(), revision, if enabled { "open" } else { "close" }.into(), None)?;
    }
    Ok(json!({"supported":true,"active":active_plugin().as_deref() == Some(BUILTIN)}))
}



pub(crate) fn change_wallpaper(
    window: WebviewWindow, plugin_id: String, revision: String, action: String, monitor: Option<usize>,
) -> Result<Value> {
    main_window(&window)?;
    let app = window.app_handle().clone();
    if action == "close" { close_for(&app, &plugin_id, &revision)?; return Ok(Value::Null); }
    authorize(&window.state::<HostState>(), &plugin_id, &revision)?;
    if !cfg!(windows) { return Err(unavailable("歌词壁纸目前仅支持 Windows")); }
    let monitors = window.available_monitors().map_err(|_| unavailable("无法读取显示器"))?;
    if action == "list" {
        return Ok(json!(monitors.iter().enumerate().map(|(index, monitor)| json!({
            "index":index, "name":monitor.name(), "width":monitor.size().width, "height":monitor.size().height
        })).collect::<Vec<_>>()));
    }
    if action != "open" { return Err(HostError::invalid("无效的壁纸操作")); }
    let selected = match monitor {
        Some(index) => monitors.get(index).cloned(),
        None => window.current_monitor().ok().flatten().or_else(|| monitors.first().cloned()),
    }.ok_or_else(|| HostError::invalid("Display unavailable"))?;
    #[cfg(windows)]
    {
        let mut session = SESSION.lock().map_err(|_| unavailable("Wallpaper session unavailable"))?;
        if let Some((id, current, _)) = session.as_ref() {
            if (id, current) != (&plugin_id, &revision) {
                return Err(HostError::new(ErrorCode::Conflict, "Wallpaper already active"));
            }
            return Ok(Value::Null);
        }
        let snapshot = native::snapshot(&window)?;
        if let Err(error) = native::attach(&window, *selected.position(), *selected.size()) {
            native::restore(&window, &snapshot)?;
            return Err(error);
        }
        *session = Some((plugin_id, revision, snapshot));
        super::desktop_remote::emit_wallpaper(&app,true);
        Ok(Value::Null)
    }
    #[cfg(not(windows))]
    { let _ = selected; Err(unavailable("Wallpaper requires Windows")) }

}

#[cfg(windows)]
mod native {
    use super::*;
    use std::{ptr::null_mut, thread, time::Duration};
    use windows_sys::Win32::{Foundation::{HWND, LPARAM}, UI::WindowsAndMessaging::*};
    use windows_sys::w;

    pub(super) struct Snapshot {
        style: isize,
        ex_style: isize,
        placement: WINDOWPLACEMENT,
    }

    pub(super) fn snapshot(window: &WebviewWindow) -> Result<Snapshot> {
        let hwnd = window.hwnd().map_err(|_| unavailable("Main window unavailable"))?.0 as HWND;
        let mut placement = WINDOWPLACEMENT::default();
        placement.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
        unsafe {
            if GetWindowPlacement(hwnd, &mut placement) == 0 {
                return Err(unavailable("Could not save main window placement"));
            }
            Ok(Snapshot { placement, style: GetWindowLongPtrW(hwnd, GWL_STYLE),
                ex_style: GetWindowLongPtrW(hwnd, GWL_EXSTYLE) })
        }
    }

    pub(super) fn restore(window: &WebviewWindow, state: &Snapshot) -> Result<()> {
        let hwnd = window.hwnd().map_err(|_| unavailable("Main window unavailable"))?.0 as HWND;
        unsafe {
            SetParent(hwnd, null_mut());
            if !GetParent(hwnd).is_null() {
                return Err(unavailable("Could not detach main window"));
            }
            SetWindowLongPtrW(hwnd, GWL_STYLE, state.style);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, state.ex_style);
            if SetWindowPos(hwnd, null_mut(), 0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED) == 0
                || SetWindowPlacement(hwnd, &state.placement) == 0
            {
                return Err(unavailable("Could not restore main window placement"));
            }
        }
        Ok(())
    }

    unsafe extern "system" fn sibling(window: HWND, data: LPARAM) -> windows_sys::core::BOOL {
        if !unsafe { FindWindowExW(window, null_mut(), w!("SHELLDLL_DefView"), null_mut()) }.is_null() {
            let worker = unsafe { FindWindowExW(null_mut(), window, w!("WorkerW"), null_mut()) };
            if !worker.is_null() {
                unsafe { *(data as *mut HWND) = worker; }
                return 0;
            }
        }
        1
    }

    fn find_worker(progman: HWND) -> HWND {
        if !unsafe { FindWindowExW(progman, null_mut(), w!("SHELLDLL_DefView"), null_mut()) }.is_null() {
            let worker = unsafe { FindWindowExW(progman, null_mut(), w!("WorkerW"), null_mut()) };
            if !worker.is_null() { return worker; }
        }
        let mut worker: HWND = null_mut();
        unsafe { EnumWindows(Some(sibling), &mut worker as *mut HWND as LPARAM); }
        worker
    }

    pub(super) fn attach(window: &WebviewWindow, position: tauri::PhysicalPosition<i32>, size: tauri::PhysicalSize<u32>) -> Result<()> {
        let progman = unsafe { FindWindowW(w!("Progman"), null_mut()) };
        if progman.is_null() { return Err(unavailable("找不到 Windows 桌面窗口")); }
        let mut worker = find_worker(progman);
        if worker.is_null() {
            unsafe { SendMessageTimeoutW(progman, 0x052c, 0x0d, 0x01, SMTO_ABORTIFHUNG, 1000, null_mut()); }
            for _ in 0..10 {
                worker = find_worker(progman);
                if !worker.is_null() { break; }
                thread::sleep(Duration::from_millis(100));
            }
        }
        if worker.is_null() { return Err(unavailable("无法找到 Windows 壁纸层")); }
        let hwnd = window.hwnd().map_err(|_| unavailable("无法读取壁纸窗口句柄"))?.0 as HWND;
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
            SetWindowLongPtrW(hwnd, GWL_STYLE, ((style & !(WS_POPUP | WS_CLIPSIBLINGS | WS_THICKFRAME | WS_MAXIMIZE)) | WS_CHILD) as isize);
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ((ex_style & !(WS_EX_ACCEPTFILES | WS_EX_APPWINDOW | WS_EX_WINDOWEDGE)) | WS_EX_NOACTIVATE) as isize);
            if GetParent(hwnd) != worker { SetParent(hwnd, worker); }
            if GetParent(hwnd) != worker { return Err(unavailable("无法挂载到 Windows 壁纸层")); }
            let mut origin = windows::Win32::Foundation::POINT { x: position.x, y: position.y };
            if !windows::Win32::Graphics::Gdi::ScreenToClient(windows::Win32::Foundation::HWND(worker), &mut origin).as_bool() {
                return Err(unavailable("无法换算壁纸层坐标"));
            }
            if SetWindowPos(hwnd, HWND_TOP, origin.x, origin.y,
                size.width as i32, size.height as i32, SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW) == 0 {
                return Err(unavailable("无法定位歌词壁纸窗口"));
            }
        }
        Ok(())
    }
}
