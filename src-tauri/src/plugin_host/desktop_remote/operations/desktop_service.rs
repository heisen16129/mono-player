use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,remote::native::CallContext}};
use serde_json::Value;
use tauri::Manager;

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&CallContext<'_>)->Result<Value>{
    context.check()?;
    let host=app.state::<HostState>();let binding=&context.access.consumer_binding;
    let result=match request.method.as_str(){
        "desktop.tray.state"=>{
            let response=crate::plugin_host::desktop_remote::tray::tray_snapshot(app.clone());
            if response.code!=1{return Err(HostError::new(ErrorCode::ServiceUnavailable,response.message));}
            serde_json::to_value(response.data).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode tray state"))
        },
        "desktop.main.openView" => {
            crate::plugin_host::desktop_remote::tray::open_main_view(app, request.params.clone())
                .map_err(|message| HostError::new(ErrorCode::ServiceUnavailable, message))?;
            Ok(Value::Null)
        },
        "desktop.main.takeView" if binding.plugin_id == "mono.ui-layout" => {
            crate::plugin_host::desktop_remote::tray::take_main_view()
                .map_err(|message| HostError::new(ErrorCode::ServiceUnavailable, message))
        },
        "desktop.tray.action"=>{
            let action=request.params["action"].as_str().ok_or_else(||HostError::invalid("Missing tray action"))?;
            if action=="exit"{crate::plugin_host::requests::authorized_all(&host.lifecycle,binding,&["system.exit"],||context.check())?;}
            context.check()?;
            crate::plugin_host::desktop_remote::tray::popup_action(app,action,request.params["pluginId"].as_str()).map_err(|message|HostError::new(ErrorCode::ServiceUnavailable,message))?;
            Ok(Value::Null)
        },
        "desktop.main.hide"=>{
            context.check()?;
            let response=crate::plugin_host::desktop_remote::tray::hide_main_window_to_tray(app.clone());
            if response.code!=1{return Err(HostError::new(ErrorCode::ServiceUnavailable,response.message));}
            Ok(Value::Null)
        },
        "desktop.main.exit"=>{context.check()?;crate::plugin_host::desktop_remote::tray::exit_app(app.clone());Ok(Value::Null)},
        "desktop.lyrics.parse"=>crate::plugin_host::local_lyrics_remote::operations::local_lyrics::parse_cached(&app.state::<crate::plugin_host::storage::domain::Domains>(),&request.params,&crate::plugin_host::storage::sqlite::Control::from_remote(context)),
        "desktop.presentation.read"=>crate::plugin_host::desktop_presentation::dispatch_checked(&host.lifecycle,binding,request,context.deadline,||context.check()),
        "desktop.actions.send"=>{
            let value={let lifecycle=host.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Desktop action state is unavailable"))?;
                crate::plugin_host::desktop_actions::dispatch_checked(&lifecycle,binding,request,||context.check())?};
            crate::plugin_host::playback_remote::emit(app,"desktopAction",&Value::Null);Ok(value)
        },
        "desktop.window.close"=>{
            context.check()?;
            if let Some(window)=app.get_webview_window("desktop-lyrics"){window.close().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Cannot close desktop lyrics"))?;}
            Ok(Value::Null)
        },
        "desktop.window.visible"=>Ok(Value::Bool(app.get_webview_window("desktop-lyrics").is_some_and(|window|window.is_visible().unwrap_or(false)))),
        "desktop.window.open"=>crate::plugin_host::desktop_remote::operations::desktop_window::open(app,context),
        "desktop.window.resize"=>crate::plugin_host::desktop_remote::operations::desktop_window::dispatch(app,request,context),
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown desktop method")),
    };
    context.check()?;result
}
