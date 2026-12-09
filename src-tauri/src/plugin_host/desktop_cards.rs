//! Desktop card Remote endpoint. Page identity comes from the gateway binding.
use super::{commands::HostState,remote::{native::{Methods,CallContext},registry::Policies}};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use serde_json::Value;
use tauri::Manager;
pub(crate) const SERVICE:&str="mono.desktop-card";
pub(crate) fn contract()->Value{serde_json::from_slice(include_bytes!("../../../packages/plugin-contracts/src/desktop-card-remote.json")).expect("compiled card contract")}
pub(crate) fn policies()->Policies{[(SERVICE.into(),[
 ("publish".into(),vec!["services.call".into(),"desktop.presentation.read".into()]),
 ("read".into(),vec!["services.call".into(),"playback.read".into(),"lyrics.read".into()]),
 ("action".into(),vec!["services.call".into(),"playback.read".into(),"lyrics.read".into()]),
].into())].into()}
pub(crate) fn implementations(app:&tauri::AppHandle)->Methods{
 [(SERVICE.into(),["publish","read","action"].into_iter().map(|name|{
  let app=app.clone();let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|dispatch(&app,name,params,context));(name.into(),method)
 }).collect())].into()
}
fn invalid()->HostError{HostError::invalid("Invalid desktop card snapshot")}
fn validate_snapshot(value:&Value)->Result<()>{
 let object=value.as_object().ok_or_else(invalid)?;
 if object.len()!=6 || !["styleId","track","lines","currentTime","isPlaying","locked"].iter().all(|key|object.contains_key(*key))
  || !value["styleId"].as_str().is_some_and(|v|v.len()<=135 && v.starts_with("plugin:"))
  || !value["currentTime"].as_f64().is_some_and(|v|v.is_finite() && v>=0.0)
  || !value["isPlaying"].is_boolean() || !value["locked"].is_boolean()
  || serde_json::to_vec(value).map_err(|_|invalid())?.len()>48*1024 {return Err(invalid());}
 let lines=value["lines"].as_array().ok_or_else(invalid)?;
 if lines.len()>2048 || lines.iter().any(|line|!line.as_object().is_some_and(|o|o.len()==2 && o.contains_key("time") && o.contains_key("text")) || !(line["time"].is_null() || line["time"].as_f64().is_some_and(|v|v.is_finite() && v>=0.0)) || !line["text"].as_str().is_some_and(|v|v.len()<=4096)){return Err(invalid());}
 if !value["track"].is_null(){
  let track=value["track"].as_object().ok_or_else(invalid)?;
  if track.keys().any(|key|!["id","title","artist","album","duration","artwork"].contains(&key.as_str())) || !value["track"]["id"].is_i64() || !value["track"]["title"].as_str().is_some_and(|v|v.len()<=4096)
   || !(value["track"]["artist"].is_null() || value["track"]["artist"].as_array().is_some_and(|items|items.len()<=128 && items.iter().all(|v|v.as_str().is_some_and(|s|s.len()<=4096))))
   || !(value["track"]["album"].is_null() || value["track"]["album"].as_str().is_some_and(|s|s.len()<=4096))
   || !(value["track"]["duration"].is_null() || value["track"]["duration"].as_f64().is_some_and(|v|v.is_finite() && v>=0.0)){return Err(invalid());}
  let image=&value["track"]["artwork"];
  if !image.is_null() && !image.as_str().is_some_and(|v|v.len()<=24*1024 && ["data:image/jpeg;base64,","data:image/png;base64,","data:image/webp;base64,"].iter().any(|prefix|v.starts_with(prefix))){return Err(invalid());}
 }
 Ok(())
}
fn dispatch(app:&tauri::AppHandle,method:&str,params:Value,context:&CallContext<'_>)->Result<Value>{
 context.check()?;let host=app.state::<HostState>();let binding=&context.access.consumer_binding;
 if method=="publish"{
  let plugin=params["pluginId"].as_str().ok_or_else(invalid)?;let instance=params["instanceId"].as_str().ok_or_else(invalid)?;let snapshot=params["snapshot"].clone();
  validate_snapshot(&snapshot)?;
  if snapshot["styleId"]!=format!("plugin:{plugin}"){return Err(invalid());}
  host.pages.lock().map_err(|_|invalid())?.publish_card(plugin,instance,binding,snapshot)?;context.check()?;return Ok(Value::Null);
 }
 if !host.pages.lock().map_err(|_|invalid())?.owns_window("desktop-lyrics",&binding.plugin_id,&binding.instance_id){return Err(HostError::new(ErrorCode::PermissionDenied,"Caller does not own a desktop card"));}
 if method=="read"{
  let life=host.lifecycle.lock().map_err(|_|invalid())?;
  let mut value=host.pages.lock().map_err(|_|invalid())?.read_card(&life,&binding.plugin_id,&binding.instance_id)?;
  let artwork=life.authorize(&binding.plugin_id,&binding.instance_id,Some("files.read")).is_ok();
  drop(life);
  if !artwork && value["track"].is_object(){value["track"]["artwork"]=Value::Null;}
  context.check()?;return Ok(value);
 }
 let action=&params["action"];
 if action=="drag" || action=="close"{
  let window=app.get_webview_window("desktop-lyrics").ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Desktop lyrics window is unavailable"))?;
  if action=="drag"{
   let appearance=super::storage::application::records::read(app,"desktop-lyrics","settings","appearance").map_err(|_|invalid())?;
   if appearance.as_ref().is_some_and(|value|value["locked"]==true){return Ok(Value::Null);}
   context.check()?;window.start_dragging().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Cannot drag desktop lyrics"))?;
  }else{context.check()?;window.close().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Cannot close desktop lyrics"))?;}
  return Ok(Value::Null);
 }
 use crate::models::plugin_host::desktop_actions::{Action, Command};
 let action: Action = serde_json::from_value(action.clone())
  .map_err(|_| HostError::invalid("Invalid card playback action"))?;
 let (method, params) = match action {
  Action::Command(Command::Previous) => ("playback.previous", serde_json::json!({})),
  Action::Command(Command::Next) => ("playback.next", serde_json::json!({})),
  Action::Command(Command::TogglePlay) => ("playback.toggle", serde_json::json!({})),
  Action::Seek(seek) => ("playback.seek", serde_json::json!({"seconds": seek.time})),
 };
 let request = crate::models::plugin_host::Request {
  api_version: 2,
  request_id: uuid::Uuid::new_v4().to_string(),
  method: method.into(),
  params,
 };
 super::playback_remote::operations::dispatch(app, &request, context)
}
