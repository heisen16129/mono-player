use crate::{models::plugin_host::{HostError,Request,Result},plugin_host::{commands::HostState,sources_remote::music::{self,Mode}}};
use serde_json::Value;
use tauri::Manager;
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Input {source_id:String,track_id:String,quality_id:String,detail:Option<Value>,source_raw:Option<Value>}
pub(super) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
 let input:Input=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid music resolve parameters"))?;
 let host=app.state::<HostState>();context.check()?;
 let legacy=input.detail.map(|detail|serde_json::json!({"detail":detail}));
 let resolved=music::resolve_music(&host,&context.access.consumer_binding,&input.source_id,&input.track_id,input.source_raw.as_ref().or_else(||legacy.as_ref()),Some(&input.quality_id),context.deadline,&||context.check(),Mode::Remote(context.ticket))?;
 context.check()?;Ok(resolved.metadata)
}
