use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{commands::HostState,requests::{authorized_all}}};
use base64::{engine::general_purpose::STANDARD,Engine as _};
use serde_json::{Value,json};
use tauri::Manager;
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {url:String}
fn input(value:Value)->Result<Input>{serde_json::from_value(value).map_err(|_|HostError::invalid("Invalid source cover parameters"))}
pub(super) fn read(app:&tauri::AppHandle,params:&Value,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let input=input(params.clone())?;let host=app.state::<HostState>();
    let active=||authorized_all(&host.lifecycle,binding,&["files.read"],||context.check());active()?;
    let image=crate::plugin_host::artwork::covers::read_remote_cover_until(&input.url,std::time::Instant::now()+deadline.remaining(),||active().map_err(|error|error.message))
        .map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Source cover is unavailable or request was revoked"))?;
    active()?;let response=json!({"url":format!("data:{};base64,{}",image.mime_type,STANDARD.encode(image.data))});
    authorized_all(&host.lifecycle,binding,&["files.read"],||{context.check()?;Ok(response)})
}

