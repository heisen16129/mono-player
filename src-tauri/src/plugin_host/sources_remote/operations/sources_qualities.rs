use crate::{models::plugin_host::{HostError,Request,Result},plugin_host::{commands::HostState,requests::{authorized_all}}};
use serde_json::Value;
use tauri::Manager;
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Input {source_id:String,track_id:String,source_raw:Option<Value>}
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let input:Input=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid source qualities parameters"))?;
    let host=app.state::<HostState>();
    let active=||authorized_all(&host.lifecycle,binding,&["sources.qualities"],||context.check());active()?;
    let result=crate::plugin_host::sources_remote::operations::sources_standard::qualities(&host,binding,&input.source_id,&input.track_id,input.source_raw.as_ref(),context)?;active()?;Ok(result)
}

