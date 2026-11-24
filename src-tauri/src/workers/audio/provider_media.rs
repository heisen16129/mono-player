use super::*;
use crate::plugin_host::remote::media_cache::Asset;
#[derive(Default)]
pub(super) struct HeldMedia(std::collections::BTreeMap<String,Asset>);
impl HeldMedia{
 fn insert(&mut self,asset:Asset)->Result<String,String>{let path=asset.path().map_err(|error|error.message)?.to_string_lossy().into_owned();self.0.insert(path.clone(),asset);Ok(path)}
 fn confirm(&mut self,path:Option<&str>){self.0.retain(|source,_|Some(source.as_str())==path);}
}
impl AudioWorkerState{
 pub(super) fn confirm_media_request(&self,request:&WorkerRequest,message:&WorkerMessage)->Result<(),String>{
  if !matches!(message,WorkerMessage::Response{ok:true,..}){return Ok(());}
  match request.method.as_str(){methods::PLAYER_STOP|methods::PLAYER_PLAY_URL=>{self.retire_file_channels(false,if request.payload.get("fade").and_then(Value::as_bool)==Some(true){31000}else{0})?;self.confirm_provider_media(None)},methods::PLAYER_PLAY_SESSION=>self.confirm_provider_media(request.payload.get("sourceId").and_then(Value::as_str)),methods::PLAYER_STATE=>{if let WorkerMessage::Response{payload:Some(payload),..}=message{match payload.get("currentPath"){Some(Value::Null)=>{self.retire_file_channels(false,0)?;self.confirm_provider_media(None)},Some(Value::String(path))=>self.confirm_provider_media(Some(path)),_=>Ok(())}}else{Ok(())}},_=>Ok(())}
 }
 // Call only while holding worker: publication and acknowledgement must use
 // the same serialization boundary as the audio command.
 pub(crate) fn hold_provider_media(&self,asset:Asset)->Result<String,String>{self.provider_media.lock().map_err(|error|error.to_string())?.insert(asset)}
 pub(crate) fn confirm_provider_media(&self,path:Option<&str>)->Result<(),String>{self.provider_media.lock().map_err(|error|error.to_string())?.confirm(path);Ok(())}
 pub(crate) fn play_provider_media(&self,app:&tauri::AppHandle,asset:Asset,fade:bool,fade_duration_ms:Option<u64>,check:&dyn Fn()->Result<(),String>)->Result<(),String>{
  check()?;let reader=crate::player::files::open(app,&asset.path().map_err(|error|error.message)?.to_string_lossy())?;let mut worker=self.lock_worker()?;check()?;let path=self.hold_provider_media(asset)?;
  let file=self.register_file_reader(reader)?;let mut request=super::session_media::request(file,fade,fade_duration_ms)?;request.payload["sourceId"]=json!(path);
  match worker.request(&request).map_err(|_|"Audio command outcome is unknown")?{WorkerMessage::Response{ok:true,..}=>{self.retire_file_channels(true,if fade{fade_duration_ms.unwrap_or(700)+1000}else{0})?;self.confirm_provider_media(Some(&path))},WorkerMessage::Response{error:Some(error),..}=>Err(error),_=>Err("Audio command outcome is unknown".into())}
 }
}

