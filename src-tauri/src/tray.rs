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
    if let Err(error) = crate::plugin_host::desktop_wallpaper::restore_main(app) {
        eprintln!("[lyrics-wallpaper] {:?}", error);
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn emit_tray_action(app: &AppHandle, action: &str) {
    crate::plugin_host::desktop_remote::emit_tray_action(app,action);
}

pub(crate) fn show_tray_menu_window(app: &AppHandle, x: f64, y: f64) -> Result<(), String> {
    const WIDTH: f64 = 228.0;
    let height = 304.0 + 33.0 * crate::plugin_host::desktop_wallpaper::tray_items(app).len() as f64;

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
        window.show().map_err(|err| err.to_string())?;
        window.set_focus().map_err(|err| err.to_string())?;
        return Ok(());
    }

    let window = WebviewWindowBuilder::new(
        app,
        "tray-menu",
        WebviewUrl::App("index.html?tray=1".into()),
    )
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
    .focused(true)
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

    Ok(())
}

pub(crate) fn popup_action(app:&AppHandle,action:&str,plugin_id:Option<&str>)->Result<(),String>{
    if let Some(window)=app.get_webview_window("tray-menu"){let _=window.hide();}
    match action {
        "show"=>show_main_window(app),
        "open-wallpaper"|"exit-wallpaper"=>{
            let plugin = plugin_id.ok_or("Missing tray contribution owner")?;
            crate::plugin_host::desktop_wallpaper::tray_action(app,plugin,action).map_err(|error|error.message)?;
            if action == "exit-wallpaper" { show_main_window(app); }
        },
        "settings"=>{show_main_window(app);emit_tray_action(app,"settings");},
        "exit"=>app.exit(0),
        "toggle-play"=>{if crate::player::player_snapshot(app)?.is_playing{crate::player::pause_playback(app)?;}else{crate::player::resume_playback(app)?;}},
        "next"=>{crate::player::next_playback(app)?;},
        "previous"=>{crate::player::previous_playback(app)?;},
        "mode-shuffle"|"mode-repeat"|"mode-fixed"=>{crate::player::queue_commands::set_mode(app,action.trim_start_matches("mode-").into())?;},
        _=>return Err("未知托盘操作".into()),
    }
    Ok(())
}

pub(crate) fn tray_snapshot(app: AppHandle) -> ApiResponse<serde_json::Value> {
    ApiResponse::from_result((|| {
        let (title, artist) = crate::player::current_track_labels(&app)?;
        let audio = crate::player::player_snapshot(&app)?;
        Ok(serde_json::json!({"title":title,"artist":artist,"isPlaying":audio.is_playing,
            "menuItems":crate::plugin_host::desktop_wallpaper::tray_items(&app)}))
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
