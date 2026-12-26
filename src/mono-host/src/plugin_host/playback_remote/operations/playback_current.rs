use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,requests::{authorized}}};
use serde_json::Value;

fn validate(params:&Value)->Result<()>{if !params.as_object().is_some_and(|params|params.is_empty()){return Err(HostError::invalid("Current playback reading accepts no parameters"));}Ok(())}
pub fn dispatch(app:&crate::context::HostContext,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
 validate(&request.params)?;let host=app.state::<HostState>();let active=||authorized(&host.lifecycle,binding,"playback.read",||context.check());active()?;
 // Waiting for the player lock and serializing a queue do not hold lifecycle.
 let unavailable=|error:crate::plugin_host::playback_remote::fault::PlaybackFault|if error.code()==&ErrorCode::Cancelled{error.into_host()}else{HostError::new(ErrorCode::ServiceUnavailable,"Current playback is unavailable")};
 let value=if request.method=="playback.bar" {
     if binding.plugin_id == "mono.playback" {
         if let Err(error) = crate::plugin_host::playback_remote::player::restore::load_pending_audio(app) {
             eprintln!("[playback-session] unable to load restored audio: {error}");
         }
     }
     crate::plugin_host::playback_remote::player::current::bar(app).map_err(unavailable)?
 } else {
     let snapshot=crate::plugin_host::playback_remote::player::current::read(app).map_err(unavailable)?;
     serde_json::to_value(snapshot).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Current playback is unavailable"))?
 };
 active()?;Ok(value)
}

