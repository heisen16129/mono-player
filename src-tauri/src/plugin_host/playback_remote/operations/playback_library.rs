use crate::{models::plugin_host::{HostError,Request,Result},plugin_host::{commands::HostState,requests::authorized_all}};
use serde_json::Value;
use tauri::Manager;
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let host=app.state::<HostState>();
    let authorize=||authorized_all(&host.lifecycle,&context.access.consumer_binding,&["library.read","playback.read","playback.control","playback.queue.write"],||context.check());
    authorize()?;
    let input=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid library track ID"))?;
    let track=crate::plugin_host::library_remote::operations::library_reads::track_by_id(app,input,context)?;
    authorize()?;
    let track=crate::plugin_host::playback_remote::player::model_track_to_queue_track(track);
    let params=serde_json::json!({"track":track});
    let command=Request{api_version:2,request_id:request.request_id.clone(),method:"playback.play".into(),params};
    authorize()?;
    crate::plugin_host::playback_remote::operations::playback_transport::dispatch(app,&command,context)?;
    authorize()?;
    Ok(Value::Null)
}
