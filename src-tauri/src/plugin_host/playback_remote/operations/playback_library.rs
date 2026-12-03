use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,requests::authorized_all,storage::{domain::Domains,sqlite::Control}}};
use serde_json::Value;
use tauri::Manager;
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let host=app.state::<HostState>();
    let authorize=||authorized_all(&host.lifecycle,&context.access.consumer_binding,&["library.read","playback.read","playback.control","playback.queue.write"],||context.check());
    authorize()?;
    let input=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid library track ID"))?;
    let track=crate::plugin_host::library_remote::repository::library_domain::playback::playback_track(&app.state::<Domains>(),input,&Control::from_remote(context))?.ok_or_else(||HostError::new(ErrorCode::NotFound,"Library track does not exist"))?;
    authorize()?;
    let params=crate::plugin_host::playback_remote::player::public::library_start_parameters(app,track)?;
    let command=Request{api_version:2,request_id:request.request_id.clone(),method:"playback.start".into(),params};
    authorize()?;
    crate::plugin_host::playback_remote::operations::playback_transport::dispatch(app,&command,context)?;
    authorize()?;
    Ok(Value::Null)
}
