use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,remote::native::CallContext}};
use serde_json::Value;
use tauri::Manager;

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&CallContext<'_>)->Result<Value>{
    context.check()?;
    let host=app.state::<HostState>();let binding=&context.access.consumer_binding;
    let result=match request.method.as_str(){
        "desktop.presentation.content"|"desktop.presentation.clock"=>crate::plugin_host::desktop_presentation::dispatch_checked(&host.lifecycle,binding,request,context.deadline,||context.check()),
        "desktop.lyrics.publish" => {
            if binding.plugin_id != "mono.playback" {
                return Err(HostError::new(ErrorCode::PermissionDenied, "Desktop lyrics publisher is unavailable"));
            }
            crate::plugin_host::requests::authorized_all(&host.lifecycle, binding, &["desktop.presentation.write"], || context.check())?;
            if request.params["content"].as_str().is_some_and(|content| content.len() > 4 * 1024 * 1024) {
                return Err(HostError::invalid("Desktop lyrics exceed content limits"));
            }
            {
                let player = app.state::<crate::plugin_host::playback_remote::player::PlayerState>();
                let mut selected = player.selected_lyrics.lock()
                    .map_err(|_| HostError::new(ErrorCode::Internal, "Current lyrics state is unavailable"))?;
                context.check()?;
                *selected = Some(request.params.clone());
            }
            if app.get_webview_window("desktop-lyrics").is_some() {
                crate::plugin_host::desktop_remote::emit(app, "lyricsChanged", &request.params);
            }
            Ok(Value::Null)
        },
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown desktop publisher method")),
    };
    context.check()?;result
}
