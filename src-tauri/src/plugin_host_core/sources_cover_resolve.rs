use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,requests::{authorized_all},remote::{covers,invoke,delegation::Scope}}};
use serde_json::{json,Value};
use tauri::Manager;
#[derive(serde::Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Input{source_id:String,track_id:String,source_raw:Option<Value>}
pub(super) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let input:Input=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid cover request"))?;
    let provider=input.source_id.as_str();
    let params=crate::plugin_host::remote::sources::track_params(&input.track_id,input.source_raw.as_ref(),None,false);
    let host=app.state::<HostState>();
    authorized_all(&host.lifecycle,binding,&["sources.covers.read"],||context.check())?;
    let capture=||{let storage=host.catalog.lock().map_err(|_|unavailable())?;let life=host.lifecycle.lock().map_err(|_|unavailable())?;host.remote_services.lock().map_err(|_|unavailable())?.capture_cover_source(storage.as_ref().ok_or_else(unavailable)?,&life,binding,provider)};
    let access=capture()?;
    let ticket=host.remote_calls.start(binding,&access.consumer_module,&request.request_id,provider)?;
    let value=invoke::call(&host,&access,params,deadline,&ticket,&Scope::default())?;let url=covers::resolved_url(&value,access.runtime)?;
    capture()?.check()?;
    authorized_all(&host.lifecycle,binding,&["sources.covers.read"],||{context.check()?;access.check()?;Ok(url.map(|url|json!({"url":url})).unwrap_or(Value::Null))})
}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Cover source is unavailable")}
