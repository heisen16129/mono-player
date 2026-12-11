use crate::api_response::ApiResponse;
use tauri::{
    AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

pub(crate) fn hide_main_window_to_tray(app: AppHandle) -> ApiResponse<()> {
    ApiResponse::from_empty_result(hide_main_window_to_tray_inner(app))
}

fn hide_main_window_to_tray_inner(app: AppHandle) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
        return Err("main window not found".to_string());
    };

    window.hide().map_err(|err| err.to_string())
}

pub(crate) fn exit_app(app: AppHandle) {
    app.exit(0);
}

pub(crate) fn show_main_window(app: &AppHandle) {
    if let Err(error) = crate::plugin_host::wallpaper_backend::platform::restore_main(app) {
        eprintln!("[lyrics-wallpaper] {:?}", error);
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        if window.is_minimized().unwrap_or(false) { let _ = window.unminimize(); }
        let _ = window.set_focus();
    }
}

static MAIN_VIEW_REQUEST: std::sync::Mutex<Option<serde_json::Value>> = std::sync::Mutex::new(None);

pub(crate) fn open_main_view(app: &AppHandle, request: serde_json::Value) -> Result<(), String> {
    if request["key"].is_string() {
        *MAIN_VIEW_REQUEST.lock().map_err(|e| e.to_string())? = Some(request);
        show_main_window(app);
        super::emit_main_view_requested(app);
    } else {
        show_main_window(app);
    }
    Ok(())
}

pub(crate) fn take_main_view() -> Result<serde_json::Value, String> {
    Ok(MAIN_VIEW_REQUEST.lock().map_err(|e| e.to_string())?.take().unwrap_or_default())
}

static TRAY_READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static TRAY_REQUESTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn focus_tray_menu(window: &tauri::WebviewWindow) -> Result<(), String> {
    window.show().map_err(|error| error.to_string())?;
    #[cfg(windows)]
    unsafe {
        let hwnd = window.hwnd().map_err(|error| error.to_string())?.0;
        windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd as _);
    }
    window.set_focus().map_err(|error| error.to_string())
}

pub(crate) fn prepare_tray_menu(app: &AppHandle) -> Result<(), String> {
    create_tray_menu_window(app, 0.0, 0.0, false)
}

pub(crate) fn show_tray_menu_window(app: &AppHandle, x: f64, y: f64) -> Result<(), String> {
    TRAY_REQUESTED.store(true, std::sync::atomic::Ordering::SeqCst);
    create_tray_menu_window(app, x, y, true)
}

fn create_tray_menu_window(app: &AppHandle, x: f64, y: f64, requested: bool) -> Result<(), String> {
    const WIDTH: f64 = 184.0;
    let height = 304.0 + 33.0 * crate::plugin_host::wallpaper_backend::platform::tray_items(app).len() as f64;

    let position = PhysicalPosition::new(
        (x - WIDTH - 10.0).max(8.0) as i32,
        (y - height - 10.0).max(8.0) as i32,
    );

    if let Some(window) = app.get_webview_window("tray-menu") {
        window
            .set_size(tauri::LogicalSize::new(WIDTH, height))
            .map_err(|err| err.to_string())?;
        window
            .set_position(position)
            .map_err(|err| err.to_string())?;
        if requested && TRAY_READY.load(std::sync::atomic::Ordering::SeqCst) {
            focus_tray_menu(&window)?;
        }
        return Ok(());
    }

    let window = crate::paths::webview(WebviewWindowBuilder::new(
        app,
        "tray-menu",
        WebviewUrl::App("index.html?tray=1".into()),
    ))
    .title("Mono Player")
    .inner_size(WIDTH, height)
    .position(position.x as f64, position.y as f64)
    .resizable(false)
    .maximizable(false)
    .minimizable(false)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .shadow(false)
    .visible(false)
    .focused(false)
    .build()
    .map_err(|err| err.to_string())?;

    let app_handle = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Focused(false) = event {
            if let Some(window) = app_handle.get_webview_window("tray-menu") {
                let _ = window.hide();
            }
        }
    });

    // A tray popup may fail to acquire focus, so Focused(false) is not guaranteed.
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut unfocused_checks = 0;
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            let Some(window) = app_handle.get_webview_window("tray-menu") else { break; };
            if window.is_visible().unwrap_or(false) && !window.is_focused().unwrap_or(false) {
                unfocused_checks += 1;
                if unfocused_checks >= 3 {
                    let _ = window.hide();
                    unfocused_checks = 0;
                }
            } else {
                unfocused_checks = 0;
            }
        }
    });

    Ok(())
}

pub(crate) fn popup_action(app:&AppHandle,action:&str,plugin_id:Option<&str>)->Result<(),String>{
    if action == "ready" {
        let window = app.get_webview_window("tray-menu").ok_or("Tray menu window unavailable")?;
        TRAY_READY.store(true, std::sync::atomic::Ordering::SeqCst);
        if TRAY_REQUESTED.load(std::sync::atomic::Ordering::SeqCst) {
            focus_tray_menu(&window)?;
        }
        return Ok(());
    }
    if let Some(window)=app.get_webview_window("tray-menu"){let _=window.hide();}
    match action {
        "dismiss" => {},
        "show"=>open_main_view(app, serde_json::json!({}))?,
        "open-wallpaper"|"exit-wallpaper"=>{
            let plugin = plugin_id.ok_or("Missing tray contribution owner")?;
            crate::plugin_host::wallpaper_backend::platform::tray_action(app,plugin,action).map_err(|error|error.message)?;
            if action == "exit-wallpaper" { show_main_window(app); }
        },
        "settings"=>{
            if !crate::plugin_host::tray_contributions::tray_items(app).iter().any(|item| item["action"] == "settings" && item["pluginId"].as_str() == plugin_id) {
                return Err("Settings tray contribution unavailable".into());
            }
            open_main_view(app, serde_json::json!({"key":"settings.page"}))?;
        },
        "exit"=>app.exit(0),
        _=>return Err("未知托盘操作".into()),
    }
    Ok(())
}

pub(crate) fn tray_snapshot(app: AppHandle) -> ApiResponse<serde_json::Value> {
    ApiResponse::from_result((|| {
        let playback = crate::plugin_host::playback_remote::player::current::bar(&app)?;
        let track = &playback["current"]["track"];
        let title = track["title"].as_str().unwrap_or("Mono Player");
        let artist = track["artist"].as_array().into_iter().flatten()
            .filter_map(serde_json::Value::as_str).collect::<Vec<_>>().join(" & ");
        Ok(serde_json::json!({"title":title,"artist":artist,"artwork":track["artwork"],"isPlaying":playback["audio"]["isPlaying"],"playbackMode":playback["playbackMode"],
            "menuItems":crate::plugin_host::tray_contributions::tray_items(&app)}))
    })())
}

pub(crate) fn update_tray_now_playing_in_background(app: &AppHandle, title: String) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(error) = update_tray_now_playing_inner(&app, &title) {
            eprintln!("[tray] update now playing failed: {error}");
        }
    });
}

fn update_tray_now_playing_inner(app: &AppHandle, title: &str) -> Result<(), String> {
    let Some(tray) = app.tray_by_id("main-tray") else {
        return Ok(());
    };

    tray.set_tooltip(Some(if title.trim().is_empty() {
        "Mono Player"
    } else {
        title.trim()
    }))
    .map_err(|err| err.to_string())
}
