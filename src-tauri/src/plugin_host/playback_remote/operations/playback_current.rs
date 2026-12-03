use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,requests::{authorized}}};
use serde_json::Value;
use tauri::Manager;
fn validate(params:&Value)->Result<()>{if !params.as_object().is_some_and(|params|params.is_empty()){return Err(HostError::invalid("Current playback reading accepts no parameters"));}Ok(())}
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
 validate(&request.params)?;let host=app.state::<HostState>();let active=||authorized(&host.lifecycle,binding,"playback.read",||context.check());active()?;
 // Waiting for the player lock and serializing a queue do not hold lifecycle.
 let snapshot=crate::plugin_host::playback_remote::player::current::read(app).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Current playback is unavailable"))?;
 let value=serde_json::to_value(snapshot).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Current playback is unavailable"))?;
 active()?;Ok(value)
}

