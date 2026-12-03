use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,remote::native::CallContext}};
use serde_json::Value;
use tauri::Manager;

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&CallContext<'_>)->Result<Value>{
    context.check()?;
    let host=app.state::<HostState>();let binding=&context.access.consumer_binding;
    let result=match request.method.as_str(){
        "desktop.presentation.content"|"desktop.presentation.clock"=>crate::plugin_host::desktop_presentation::dispatch_checked(&host.lifecycle,binding,request,context.deadline,||context.check()),
        "desktop.actions.take"=>{
            let lifecycle=host.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Desktop action state is unavailable"))?;
            crate::plugin_host::desktop_actions::dispatch_checked(&lifecycle,binding,request,||context.check())
        },
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown desktop publisher method")),
    };
    context.check()?;result
}
