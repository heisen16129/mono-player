use crate::{
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{
        commands::HostState,
        requests::authorized,
    },
};
use serde_json::Value;
use tauri::Manager;

fn validate(params: &Value) -> Result<()> {
    if params.as_object().map(|object| object.len()) != Some(0) {
        return Err(HostError::invalid(
            "Session reading accepts an empty object",
        ));
    }
    Ok(())
}

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    validate(&request.params)?;
    let host = app.state::<HostState>();
    authorized(&host.lifecycle, binding, "playback.read", || {
        context.check()
    })?;
    // Database reads wait outside the lifecycle lock. Revoked
    // readers cannot receive the result.
    let session = crate::plugin_host::playback_remote::player::session::read(app,&crate::plugin_host::storage::sqlite::Control::from_remote(context)).map_err(|_| {
        HostError::new(
            ErrorCode::ServiceUnavailable,
            "Playback session is unavailable",
        )
    })?;
    authorized(&host.lifecycle, binding, "playback.read", || {
        context.check()?;
        serde_json::to_value(session).map_err(|_| {
            HostError::new(
                ErrorCode::ServiceUnavailable,
                "Playback session is unavailable",
            )
        })
    })
}


