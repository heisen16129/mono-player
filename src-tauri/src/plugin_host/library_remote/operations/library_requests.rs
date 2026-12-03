
use crate::{
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{commands::HostState, gateway::library_permissions, requests::authorized_all},
};
use serde_json::Value;
use tauri::Manager;

pub(crate) fn dispatch_remote(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    if crate::plugin_host::library_remote::operations::library_reads::accepts(&request.method) {
        let permissions=library_permissions(&request.method).ok_or_else(||HostError::invalid("Unknown library read"))?;
        let host=app.state::<HostState>();
        authorized_all(&host.lifecycle,&context.access.consumer_binding,permissions,||context.check())?;
        let control=crate::plugin_host::storage::sqlite::Control::from_remote(context);
        let value=crate::plugin_host::library_remote::operations::library_reads::read(&app.state::<crate::plugin_host::storage::domain::Domains>(),request,&control)?;
        context.check()?;return Ok(value);
    }
    let host=app.state::<HostState>();
    let permissions=library_permissions(&request.method).ok_or_else(||HostError::new(ErrorCode::NotFound,"Unknown library method"))?;
    authorized_all(&host.lifecycle,&context.access.consumer_binding,permissions,||context.check())?;
    let engine=app.state::<crate::plugin_host::storage::domain::Domains>();
    let control=crate::plugin_host::storage::sqlite::Control::from_remote(context);
    let (value,event)=if matches!(request.method.as_str(),"library.favorites"|"library.playlists") {
        if !request.params.as_object().is_some_and(|params|params.is_empty()){return Err(HostError::invalid("Core library reads accept an empty object"));}
        (crate::plugin_host::library_remote::repository::collections_domain::read(&engine,request.method=="library.favorites",&control).map_err(collection_error)?,None)
    }else{
        let input=serde_json::from_value(serde_json::json!({"method":request.method,"params":request.params})).map_err(|_|HostError::invalid("Invalid collection parameters"))?;
        let(value,event)=crate::plugin_host::library_remote::repository::collections_domain::mutate(&engine,input,&control).map_err(collection_error)?;(value,Some(event))
    };
    if let Some(event)=event {let _=crate::plugin_host::service_events::emit_library(app,event);}
    context.check()?;Ok(value)
}

fn collection_error(error:HostError)->HostError {
    if matches!(error.message.as_str(),"歌曲路径不能为空"|"歌单名称不能为空"|"已存在同名歌单"|"歌单不存在"){return HostError::invalid(error.message);}
    if error.code==ErrorCode::Conflict{return HostError::new(ErrorCode::Conflict,"Collection update conflicted; refresh before retrying");}
    if matches!(error.code,ErrorCode::Cancelled|ErrorCode::PluginDisabled|ErrorCode::ServiceUnavailable){return error;}
    HostError::new(ErrorCode::ServiceUnavailable,"Collection update failed")
}





