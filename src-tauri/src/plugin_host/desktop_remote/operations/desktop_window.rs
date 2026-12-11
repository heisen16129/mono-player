use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result,desktop_window::Resize},plugin_host::{commands::HostState,requests::authorized_all,remote::native::CallContext}};
use serde_json::Value;
use tauri::Manager;

pub(crate) fn open(app:&tauri::AppHandle,context:&CallContext<'_>)->Result<Value>{
    let host=app.state::<HostState>();
    let check=||authorized_all(&host.lifecycle,&context.access.consumer_binding,&["services.call","desktop.window.open"],||context.check());
    check()?;
    if let Some(window)=app.get_webview_window("desktop-lyrics"){
        window.set_always_on_top(true).and_then(|_|window.show()).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Unable to show desktop lyrics"))?;
        super::super::emit(app, "desktopLyricsVisibilityChanged", &Value::Bool(true));
        check()?;return Ok(Value::Null);
    }
    let position=crate::plugin_host::storage::application::store::read_value(app,"desktopLyrics.position").map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Unable to read desktop lyrics position"))?;
    check()?;
    let builder=crate::paths::webview(tauri::WebviewWindowBuilder::new(app,"desktop-lyrics",tauri::WebviewUrl::App("index.html?desktopLyrics".into())))
        .title("Desktop Lyrics").inner_size(880.0,120.0).min_inner_size(480.0,88.0)
        .decorations(false).transparent(true).background_color(tauri::webview::Color(0,0,0,0)).resizable(true).always_on_top(true).skip_taskbar(true).shadow(false).focused(false);
    let mut saved_position = None;
    if let Some(position)=position{
        if let Some((x,y))=position["x"].as_f64().zip(position["y"].as_f64()).filter(|(x,y)|x.is_finite()&&y.is_finite()&&x.abs()<=i32::MAX as f64&&y.abs()<=i32::MAX as f64){
            saved_position = Some((x.round() as i32, y.round() as i32));
        }
    }
    let window=builder.build().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Unable to create desktop lyrics window"))?;
    if let Some((x,y))=saved_position {
        if window.set_position(tauri::PhysicalPosition::new(x,y)).is_err(){let _=window.close();return Err(HostError::new(ErrorCode::ServiceUnavailable,"Unable to restore desktop lyrics position"));}
    } else if window.center().is_err(){let _=window.close();return Err(HostError::new(ErrorCode::ServiceUnavailable,"Unable to center desktop lyrics"));}
    if let Err(error)=check(){let _=window.close();return Err(error);}
    let desktop_app = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            crate::plugin_host::desktop_remote::emit(&desktop_app, "desktopLyricsClosed", &Value::Null);
            crate::plugin_host::desktop_remote::emit(&desktop_app, "desktopLyricsVisibilityChanged", &Value::Bool(false));
        }
    });
    super::super::emit(app, "desktopLyricsVisibilityChanged", &Value::Bool(true));
    Ok(Value::Null)
}
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let size:Resize=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid desktop window parameters"))?;size.validate()?;
    let host=app.state::<HostState>();let active=||authorized_all(&host.lifecycle,binding,&["desktop.window.resize"],||context.check());active()?;
    let window=app.get_webview_window("desktop-lyrics").ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Desktop lyrics window is unavailable"))?;
    crate::plugin_host::desktop_remote::desktop_window::resize(&window,size,||active().map_err(|error|error.message)).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Desktop window resize failed or was revoked"))?;
    authorized_all(&host.lifecycle,binding,&["desktop.window.resize"],||{context.check()?;Ok(Value::Null)})
}
