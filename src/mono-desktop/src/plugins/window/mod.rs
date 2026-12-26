//! The actual native window business lives in the Desktop process.
use super::{Service,Method};
use crate::{wire_types::{ErrorCode,HostError,Result},plugin_host::desktop_remote::{tray,desktop_window,platform::fonts}};
use serde_json::{json,Value};
use tauri::{AppHandle,Manager,WebviewWindow,WebviewWindowBuilder,WebviewUrl};
pub(crate) const ID:&str="mono.window-desktop-service";

pub(super) fn register()->Result<Service>{
    let methods:[(&str,Method);11]=[
        ("mainWindowIsMaximized",is_maximized),("minimizeMainWindow",minimize),("toggleMainWindowMaximize",toggle_maximize),
        ("closeMainWindow",close_main),("exitApp",exit),("hideToTray",hide),
        ("openWindow",open_lyrics_window),("closeWindow",close_lyrics),("windowVisible",lyrics_visible),("resize",resize),("listFonts",list_fonts),
    ];
    Service::new(include_bytes!("package.json"),include_bytes!("remote.json"),methods.into_iter().collect())
}
fn window(app:&AppHandle,label:&str)->Result<WebviewWindow>{
    app.get_webview_window(label).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,format!("Window {label} unavailable")))
}
fn is_maximized(app:&AppHandle,_:&str,_:Value)->Result<Value>{Ok(json!(window(app,"main")?.is_maximized().map_err(|e|e.to_string())?))}
fn minimize(app:&AppHandle,_:&str,_:Value)->Result<Value>{window(app,"main")?.minimize().map_err(|e|e.to_string())?;Ok(Value::Null)}
fn toggle_maximize(app:&AppHandle,_:&str,_:Value)->Result<Value>{
    let w=window(app,"main")?;if w.is_maximized().map_err(|e|e.to_string())?{w.unmaximize()}else{w.maximize()}.map_err(|e|e.to_string())?;Ok(Value::Null)
}
fn setting(app:&AppHandle,namespace:&str)->Result<Value>{
    crate::ipc::provider_request(app,ID,"mono.settings-host-service","read",json!({"namespace":namespace}))
}
fn close_main(app:&AppHandle,_:&str,_:Value)->Result<Value>{
    // Read shared preference data through the same Remote gateway. The
    // decision to hide or exit and the native action itself belong here.
    let prefs=setting(app,"mono.ui-layout")?;
    if prefs["closeAction"]=="tray"{hide(app,"",Value::Null)}else{exit(app,"",Value::Null)}
}
fn exit(app:&AppHandle,_:&str,_:Value)->Result<Value>{app.exit(0);Ok(Value::Null)}
fn hide(app:&AppHandle,_:&str,_:Value)->Result<Value>{tray::hide_main_window_to_tray(app.clone())?;Ok(Value::Null)}
fn open_lyrics_window(app:&AppHandle,_:&str,_:Value)->Result<Value>{
    let position=setting(app,"mono.desktop-lyrics.position")?;
    open_lyrics(app,&position)?;
    crate::ipc::provider_event(app,ID,ID,"desktopLyricsVisibilityChanged",json!(true));
    Ok(Value::Null)
}
fn close_lyrics(app:&AppHandle,_:&str,_:Value)->Result<Value>{if let Some(window)=app.get_webview_window("desktop-lyrics"){window.close().map_err(|e|e.to_string())?;}Ok(Value::Null)}
fn lyrics_visible(app:&AppHandle,_:&str,_:Value)->Result<Value>{Ok(json!(app.get_webview_window("desktop-lyrics").is_some_and(|w|w.is_visible().unwrap_or(false))))}
fn resize(app:&AppHandle,_:&str,params:Value)->Result<Value>{let size=serde_json::from_value(params).map_err(|_|HostError::invalid("Invalid desktop window parameters"))?;desktop_window::resize(&window(app,"desktop-lyrics")?,size,||Ok(())).map(|_|Value::Null)}
fn list_fonts(_:&AppHandle,_:&str,_:Value)->Result<Value>{Ok(json!(fonts::list_system_font_families()?))}
pub(crate) fn lyrics_destroyed(app:&AppHandle){
    crate::ipc::provider_event(app,ID,ID,"desktopLyricsClosed",Value::Null);
    crate::ipc::provider_event(app,ID,ID,"desktopLyricsVisibilityChanged",json!(false));
}
fn open_lyrics(app:&AppHandle,position:&Value)->Result<Value>{
    if let Some(window)=app.get_webview_window("desktop-lyrics"){window.set_always_on_top(true).and_then(|_|window.show()).map_err(|e|e.to_string())?;return Ok(Value::Null);}
    let builder=crate::paths::webview(WebviewWindowBuilder::new(app,"desktop-lyrics",WebviewUrl::App("index.html?desktopLyrics".into())))
        .title("Desktop Lyrics").inner_size(880.0,120.0).min_inner_size(480.0,88.0).decorations(false).transparent(true).background_color(tauri::webview::Color(0,0,0,0)).resizable(true).always_on_top(true).skip_taskbar(true).shadow(false).focused(false);
    crate::ipc::register_window(app,"desktop-lyrics",mono_ipc_protocol::desktop::WindowScope::Desktop)?;
    let window=match builder.build(){Ok(window)=>window,Err(error)=>{crate::ipc::unregister_window(app,"desktop-lyrics");return Err(error.to_string().into());}};
    let operation=if let Some((x,y))=position["x"].as_f64().zip(position["y"].as_f64()).filter(|(x,y)|x.is_finite()&&y.is_finite()&&x.abs()<=i32::MAX as f64&&y.abs()<=i32::MAX as f64){window.set_position(tauri::PhysicalPosition::new(x.round()as i32,y.round()as i32))}else{window.center()};
    if let Err(error)=operation{let _=window.close();return Err(error.to_string().into());}Ok(Value::Null)
}
