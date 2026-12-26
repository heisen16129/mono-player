use crate::{
    context::HostContext, models::plugin_host::{ErrorCode, HostError, Request, Result},
};
use serde_json::{json, Value};

pub(super) fn dispatch(app: &HostContext, profile: &str, request: &Request) -> Result<Value> {
    if request.method == "host.web.start" {
        if app.is_exiting() { return Err(shutting_down()); }
        #[derive(serde::Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Options { port: u16, open: bool }
        let options: Options = serde_json::from_value(request.params.clone())
            .map_err(|_| HostError::invalid("Invalid Web options"))?;
        if options.port == 0 { return Err(HostError::invalid("Invalid Web port")); }
        return crate::plugin_host::web::start_explicit(app, options.port, options.open)
            .map_err(|message| HostError::new(ErrorCode::ServiceUnavailable, message));
    }
    if !request.params.as_object().is_some_and(|params| params.is_empty()) {
        return Err(HostError::invalid("Unexpected host lifecycle parameters"));
    }
    match request.method.as_str() {
        "host.status" => Ok(json!({"running":true,"stopping":app.is_exiting(),"host":"headless","profile":profile,"pid":std::process::id()})),
        "host.stop" => Ok(json!({"stopping":true})),
        _ if app.is_exiting() => Err(shutting_down()),
        "host.web.status" => Ok(crate::plugin_host::web::status(app)),
        "host.web.stop" => crate::plugin_host::web::stop_explicit(app)
            .map_err(|message| HostError::new(ErrorCode::ServiceUnavailable, message)),
        _ => Err(HostError::new(ErrorCode::NotFound, "Unknown local host operation")),
    }
}
pub(super) fn shutting_down() -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, "Mono host is shutting down")
}
