use crate::{models::plugin_host::{HostError,Request,Result,source_search::Search},plugin_host::{commands::HostState,remote::sources}};
use serde_json::Value;
use tauri::Manager;
use crate::plugin_host::sources_remote::operations::sources_standard::Kind;
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
 let input:Search=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid source search"))?;
 let binding=&context.access.consumer_binding;let host=app.state::<HostState>();
 let kind=match input.capability.as_str(){"music"=>Kind::Music,"lyrics"=>{
  if sources::lyrics_catalog(&host,binding)?.iter().any(|source|source["id"]==input.source_id)
      && sources::catalog(&host,binding)?.iter().any(|source|source["id"]==input.source_id){Kind::Music}else{Kind::Lyrics}
 },"covers"=>{
  let music=sources::catalog(&host,binding)?;
  if music.iter().any(|source|source["id"]==input.source_id){Kind::Music}
  else if sources::lyrics_catalog(&host,binding)?.iter().any(|source|source["id"]==input.source_id){Kind::Lyrics}
  else{return Err(HostError::invalid("Source is unavailable"));}
 },_=>return Err(HostError::invalid("Invalid source search capability"))};
 let position=input.position()?;
 context.check()?;
 let (mut value,next)=crate::plugin_host::sources_remote::operations::sources_standard::search_kind(&host,binding,&input.source_id,input.keyword.trim(),position,context,kind,input.limit)?;
 context.check()?;value["nextCursor"]=serde_json::to_value(input.next(next)?).map_err(|_|HostError::invalid("Cannot encode search cursor"))?;Ok(value)
}
