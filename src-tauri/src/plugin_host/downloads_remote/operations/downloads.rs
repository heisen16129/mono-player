use crate::{
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{
        commands::HostState,
        requests::authorized,
    },
};
use serde_json::Value;
use tauri::Manager;
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct RecordReference {id:String}
pub(crate) fn record_id(params:&Value)->Result<String>{
    let params:RecordReference=serde_json::from_value(params.clone()).map_err(|_|HostError::invalid("Invalid download record parameters"))?;
    if params.id.trim().is_empty() || params.id.len()>32768 || params.id.chars().any(char::is_control){return Err(HostError::invalid("Invalid download record ID"));}
    Ok(params.id)
}
pub(crate) fn failure(message:String)->HostError{
    use crate::plugin_host::downloads_remote::download_records::control::{MISSING,CHANGED};
    match message.as_str(){
        MISSING=>HostError::new(ErrorCode::NotFound,message),
        CHANGED=>HostError::new(ErrorCode::Conflict,message),
        _=>HostError::new(ErrorCode::ServiceUnavailable,"Downloads are unavailable"),
    }
}
pub(crate) fn busy()->HostError {HostError::new(ErrorCode::Conflict,"下载状态正在更新，请刷新后重试")}

fn validate(params: &Value) -> Result<()> {
    if params.as_object().map(|object| object.len()) != Some(0) {
        return Err(HostError::invalid(
            "Downloads snapshot accepts an empty object",
        ));
    }
    Ok(())
}
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let keys = if request.method == "downloads.statuses" {
        Some(serde_json::from_value(request.params["keys"].clone()).map_err(|_| HostError::invalid("Invalid download keys"))?)
    } else { validate(&request.params)?; None };
    let host = app.state::<HostState>();
    authorized(&host.lifecycle, binding, "downloads.read", || {
        context.check()
    })?;
    use super::super::repository::downloads_domain;
    let domains = app.state::<crate::plugin_host::storage::domain::Domains>();
    let control = crate::plugin_host::storage::sqlite::Control::from_remote(context);
    let result = match keys {
        Some(keys) => downloads_domain::statuses(&domains, keys, &control)?,
        None => downloads_domain::snapshot(&domains, &control)?,
    };
    authorized(&host.lifecycle, binding, "downloads.read", || {
        context.check()?;
        Ok(result)
    })
}

