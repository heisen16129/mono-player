use crate::{models::{TrackLyrics,plugin_host::{ErrorCode,HostError,Result}},plugin_host::{commands::HostState,gateway::Binding,requests::Deadline,remote::{invoke,delegation::Scope,calls::Ticket}}};
use serde_json::json;
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Download lyric source is unavailable")}
pub(crate) fn resolve_download(state:&HostState,consumer:&Binding,provider:&str,track:&str,raw:Option<&serde_json::Value>,deadline:Deadline,parent:&Ticket,check:&dyn Fn()->Result<()>)->Result<Option<TrackLyrics>>{
 check()?;
 let access=(||{
  let storage=state.catalog.lock().map_err(|_|unavailable())?;let life=state.lifecycle.lock().map_err(|_|unavailable())?;
  state.remote_services.lock().map_err(|_|unavailable())?.capture_download_lyrics(storage.as_ref().ok_or_else(unavailable)?,&life,consumer,provider)
 })();
 let access=match access{Err(error) if error.code==ErrorCode::Unsupported=>return Ok(None),value=>value?};
 let request=uuid::Uuid::new_v4().to_string();
 let ticket=state.remote_calls.start(consumer,&access.consumer_module,&request,provider)?.inherit_cancellation(parent);
 let value=match invoke::call(state,&access,super::super::remote::sources::track_params(track,raw,None,true),deadline,&ticket,&Scope::default()){
  Err(error) if error.code==ErrorCode::NotFound=>return Ok(None),value=>value?
 };
 check()?;access.check()?;super::super::remote::lyrics::validate("resolve",&value,true)?;
 if value.is_null(){return Ok(None);}
 let lyrics=serde_json::from_value(json!({"providerId":provider,"trackId":track,"lyrics":value["lyrics"],"defaultFormat":value["defaultFormat"]})).map_err(|_|HostError::invalid("Invalid download lyrics"))?;
 Ok(Some(lyrics))
}
