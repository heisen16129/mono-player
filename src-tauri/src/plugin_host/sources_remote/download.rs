use crate::{plugin_host::downloads_remote::downloads::{DownloadTrackRequest,ResolvedDownloadTrackRequest,track_lyrics_variant},models::{TrackLyrics,plugin_host::{ErrorCode,HostError,Result,source_download::DownloadMusic}},plugin_host::{commands::HostState,gateway::Binding,requests::{Deadline,authorized_all},remote::{sources,media_cache::Asset,calls::Ticket,native::CallContext,invoke,delegation::Scope}}};
use serde_json::{Value,json};
use tauri::Manager;
const PERMISSIONS:&[&str]=&["downloads.read","downloads.enqueue"];
fn download_stage<T>(stage:&str,operation:impl FnOnce()->Result<T>)->Result<T>{
 eprintln!("[download] stage={stage} started");
 match operation(){Ok(value)=>{eprintln!("[download] stage={stage} completed");Ok(value)},Err(error)=>{eprintln!("[download] stage={stage} failed code={:?}",error.code);Err(HostError::new(error.code,format!("{stage}失败：{}",error.message)))}}
}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Download source is unavailable")}
pub(crate) fn dispatch(app:&tauri::AppHandle,params:&Value,context:&CallContext<'_>)->Result<Value>{
 let input:DownloadMusic=serde_json::from_value(params.clone()).map_err(|_|HostError::invalid("Invalid music download parameters"))?;
 let host=app.state::<HostState>();context.check()?;
 let download_dir = match input.download_dir.filter(|path| !path.trim().is_empty()) {
  Some(path) => path,
  None => crate::plugin_host::settings_remote::persistence::read(app)
   .map_err(|error| HostError::new(ErrorCode::ServiceUnavailable, error))?
   .and_then(|settings| settings["downloadDir"].as_str().filter(|path| !path.trim().is_empty()).map(str::to_owned))
   .ok_or_else(|| HostError::invalid("请在 Mono 设置中配置下载目录，或为本次下载指定目录"))?,
 };
 context.check()?;
 let reuse_playback=if input.use_playback_source {
  let audio=crate::plugin_host::playback_remote::player::player_snapshot(app).map_err(|e|HostError::new(ErrorCode::ServiceUnavailable,e))?;
  input.track.as_ref().is_some_and(|track|can_reuse_playback(&track.path,audio.current_path.as_deref(),audio.is_buffering))
 }else{false};
 if reuse_playback {
  let current=crate::plugin_host::playback_remote::player::current::read(app).map_err(|e|HostError::new(ErrorCode::ServiceUnavailable,e))?.ok_or_else(||HostError::invalid("No current playback track"))?;
  let current=serde_json::to_value(current).map_err(|_|HostError::invalid("Invalid current playback"))?;
  let track=input.track.ok_or_else(||HostError::invalid("Missing playback download track"))?;
  let confirmed=&current["track"];
  if confirmed["id"].as_i64()!=Some(track.id) || confirmed["path"].as_str()!=Some(track.path.as_str()) {return Err(HostError::new(ErrorCode::Conflict,"Current playback track changed"));}
  let request=DownloadTrackRequest{task_id:None,download_dir,track,preferred_quality:input.quality_id,quality_fallback:None,lyric_format:input.lyric_format,track_lyrics:input.track_lyrics};
  return crate::plugin_host::downloads_remote::operations::downloads_enqueue::enqueue_prepared(app,request,context,|app,context,request|{
   let host=app.state::<HostState>();
   let usable=|lyrics:&TrackLyrics|lyrics.lyrics.iter().any(|variant|!variant.content.trim().is_empty());
   request.track_lyrics=request.track_lyrics.clone().filter(usable)
    .or_else(||request.track.associated_lyrics.clone().filter(usable))
    .or_else(||request.track.lyrics.clone().filter(usable));
   if request.track_lyrics.is_none() {
    if let (Some(provider),Some(id))=(&request.track.source_provider_id,&request.track.source_id) {
     let deadline=Deadline::after(context.deadline.remaining().min(std::time::Duration::from_secs(5)));
     match super::lyrics::resolve_download(&host,&context.access.consumer_binding,provider,id,request.track.source_raw.as_ref(),deadline,context.ticket,&||context.check()) {
      Ok(lyrics)=>request.track_lyrics=lyrics,
      Err(error)=>eprintln!("[download] playback lyrics unavailable; continuing audio download: {}",error.message),
     }
    }
   }
   context.check()?;
   crate::plugin_host::downloads_remote::downloads::resolve_download_track_request(app,request.clone()).map(|value|(value,None)).map_err(|e|HostError::new(ErrorCode::ServiceUnavailable,e))
  });
 }

 if let Some(url)=input.url.as_deref(){
  if input.source_id.is_some() || input.track_id.is_some(){return Err(HostError::invalid("Use either a URL or a source track"));}
  let parsed=tauri::Url::parse(url).map_err(|_|HostError::invalid("Invalid download URL"))?;
  if !matches!(parsed.scheme(),"http"|"https") || parsed.host_str().is_none(){return Err(HostError::invalid("Download URL must use HTTP or HTTPS"));}
  let url=url.to_owned();
  let title=input.title.clone().or_else(||parsed.path_segments().and_then(|mut segments|segments.next_back()).filter(|name|!name.is_empty()).map(str::to_owned)).unwrap_or_else(||"download".into());
  let mut track=match input.track{Some(track)=>{
   if track.source_provider_id.as_deref().is_some_and(sources::is_standard){return Err(HostError::invalid("URL download cannot contain a source track"));}track
  },None=>{
   use sha2::{Digest,Sha256};
   serde_json::from_value(json!({"id":0,"path":url,"title":title,"sourceName":"URL","sourceId":format!("{:x}",Sha256::digest(url.as_bytes()))})).map_err(|_|HostError::invalid("Cannot create URL download track"))?
  }};
  track.path=url;track.source_provider_id=None;
  if let Some(title)=input.title{track.title=title;}
  return enqueue(app,DownloadTrackRequest{task_id:None,download_dir,track,preferred_quality:input.quality_id,quality_fallback:input.quality_fallback,lyric_format:input.lyric_format,track_lyrics:input.track_lyrics},context);
 }
 let source_id=input.source_id.as_deref().filter(|id|!id.is_empty()).ok_or_else(||HostError::invalid("Missing music source identity"))?.to_owned();
 let track_id=input.track_id.as_deref().filter(|id|!id.is_empty()).ok_or_else(||HostError::invalid("Missing source track identity"))?.to_owned();
 if input.title.is_some(){return Err(HostError::invalid("Title is only used for URL downloads; source metadata belongs in track"));}

 let (name,origin)=super::music::download_identity(&host,&context.access.consumer_binding,&source_id,context.ticket)?;
 let mut track=match input.track{Some(track)=>{
  if track.source_provider_id.as_deref()!=Some(source_id.as_str()) || track.source_id.as_deref()!=Some(track_id.as_str()){return Err(HostError::invalid("Download track does not match its source"));}track
 },None=>serde_json::from_value(json!({"id":0,"path":format!("plugin://{}/{}",source_id,track_id),"title":track_id})).map_err(|_|HostError::invalid("Cannot create download track"))?};
 track.source_provider_id=Some(source_id);track.source_id=Some(track_id);track.source_name=Some(name);track.source_raw=Some(crate::models::plugin_host::source_origin::SourceOrigin::from_raw(Some(&origin)).unwrap().stamp(track.source_raw.as_ref()));
 enqueue(app,DownloadTrackRequest{task_id:None,download_dir,track,preferred_quality:input.quality_id,quality_fallback:input.quality_fallback,lyric_format:input.lyric_format,track_lyrics:input.track_lyrics},context)
}
pub(crate) fn enqueue(app:&tauri::AppHandle,request:DownloadTrackRequest,context:&CallContext<'_>)->Result<Value>{
 crate::plugin_host::downloads_remote::operations::downloads_enqueue::enqueue_prepared(app,request,context,|app,context,request|{let host=app.state::<HostState>();let binding=&context.access.consumer_binding;prepare(app,binding,request,context.deadline,context.ticket,&||authorized_all(&host.lifecycle,binding,PERMISSIONS,||context.check()))})
}
pub(crate) fn prepare(app:&tauri::AppHandle,binding:&Binding,request:&mut DownloadTrackRequest,deadline:Deadline,parent:&Ticket,check:&dyn Fn()->Result<()>)->Result<(ResolvedDownloadTrackRequest,Option<Asset>)>{
 let standard=request.track.source_provider_id.as_deref().is_some_and(sources::is_standard);
 if !standard{return crate::plugin_host::downloads_remote::downloads::resolve_download_track_request(app,request.clone()).map(|value|(value,None)).map_err(|message|HostError::new(ErrorCode::ServiceUnavailable,message));}
 let host=app.state::<HostState>();
 let provider=super::music::select_download(&host,binding,request.track.source_provider_id.as_deref().unwrap(),request.track.source_raw.as_ref())?;
 let track_id=request.track.source_id.clone().ok_or_else(||HostError::invalid("Missing provider track identity"))?;
 let behavior;
 let direction = match request.quality_fallback.as_deref() {
  Some(direction) => direction,
  None => {
   behavior = crate::plugin_host::playback_behavior_service::read(app)?;
   behavior["qualityFallback"].as_str().unwrap_or("none")
  }
 };
 let raw = request.track.source_raw.as_ref();
 let preferred = request.preferred_quality.as_deref().map(str::trim).filter(|quality|!quality.is_empty());
 let mode = super::music::Mode::Download(parent);
 let resolve = |quality: Option<&str>| super::music::resolve_music(&host,binding,&provider,&track_id,raw,quality,deadline,check,mode);
 let retryable = |error: &HostError| matches!(error.code, ErrorCode::ServiceUnavailable | ErrorCode::NotFound);
 let music = download_stage("获取歌曲下载地址", || {
  let mut result = resolve(preferred);
  if matches!(direction, "lower" | "higher") && result.as_ref().is_err_and(retryable) {
   let qualities = super::music::qualities(&host,binding,&provider,&track_id,raw,deadline,check,mode)?;
   if let Some(initial) = preferred.or(qualities.default_quality.as_deref()) {
    for candidate in crate::plugin_host::playback_behavior_service::retry_order(&qualities.options,initial,direction) {
     check()?;
     deadline.check()?;
     result = resolve(Some(&candidate));
     if !result.as_ref().is_err_and(retryable) { break; }
    }
   }
  }
  result
 })?;check()?;
 let track=&mut request.track;
 track.source_provider_id=Some(provider.clone());
 track.source_raw=Some(crate::models::plugin_host::source_origin::SourceOrigin::from_parts(&music.source.plugin_id,&music.source.revision,&music.source.module_id,&music.source.service_id,"3.0.0").stamp(track.source_raw.as_ref()));
 if let Some(title)=music.metadata["title"].as_str(){track.title=title.into();}
 if let Some(artists)=music.metadata["artists"].as_array(){track.set_artists(artists);}
 if let Some(album)=music.metadata["album"].as_str(){track.album=Some(album.into());}
 if let Some(duration)=music.metadata["duration"].as_f64().filter(|duration|duration.is_finite() && *duration>=0.0){track.duration=Some(duration as u64);}
 let usable=|lyrics:&TrackLyrics|lyrics.lyrics.iter().any(|variant|!variant.content.trim().is_empty());
 if request.track_lyrics.as_ref().is_some_and(usable){track.lyrics=request.track_lyrics.clone();}
 else if track.associated_lyrics.as_ref().is_some_and(usable){track.lyrics=track.associated_lyrics.clone();}
 else if !track.lyrics.as_ref().is_some_and(usable){
  track.lyrics=match super::lyrics::resolve_download(&host,binding,&provider,&track_id,track.source_raw.as_ref(),deadline,parent,check){
   Ok(lyrics)=>lyrics,
   Err(error) if matches!(error.code,ErrorCode::Cancelled|ErrorCode::PermissionDenied|ErrorCode::PluginDisabled|ErrorCode::Conflict)=>return Err(error),
   Err(error)=>{check()?;deadline.check()?;eprintln!("[download] lyrics unavailable; continuing audio download code={:?}",error.code);None},
  };
 }
 track.artwork=music.metadata["artwork"].as_str().filter(|url|!url.trim().is_empty()).map(str::to_owned).or_else(||track.associated_artwork.clone().or(track.artwork.clone()).filter(|url|!url.trim().is_empty()));
 if track.artwork.is_none(){
  track.artwork=match cover(&host,binding,&provider,&track_id,track.source_raw.as_ref(),deadline,parent,check){
   Ok(artwork)=>artwork,
   Err(error) if matches!(error.code,ErrorCode::Cancelled|ErrorCode::PermissionDenied|ErrorCode::PluginDisabled|ErrorCode::Conflict)=>return Err(error),
   Err(error)=>{check()?;deadline.check()?;eprintln!("[download] cover unavailable; continuing audio download code={:?}",error.code);None},
  };
 }
 let variant=track_lyrics_variant(&track.lyrics,request.lyric_format.as_deref());check()?;
 Ok((ResolvedDownloadTrackRequest{task_id:request.task_id.clone(),url:music.url,native_media:None,download_dir:request.download_dir.clone(),title:track.title.clone(),artist:track.artist.clone(),album:track.album.clone(),duration:track.duration,year:track.year,genre:track.genre.clone(),track_number:track.track_number,lyrics:variant.as_ref().map(|variant|variant.content.clone()),lyrics_format:variant.map(|variant|variant.format),artwork:track.artwork.clone()},None))
}
fn cover(state:&HostState,consumer:&Binding,provider:&str,track:&str,raw:Option<&Value>,deadline:Deadline,parent:&Ticket,check:&dyn Fn()->Result<()>)->Result<Option<String>>{
 check()?;
 let access=(||{let db=state.domains.as_ref().ok_or_else(unavailable)?;let life=state.lifecycle.lock().map_err(|_|unavailable())?;state.remote_services.lock().map_err(|_|unavailable())?.capture_download_cover(db,&life,consumer,provider)})();
 let access=match access{Err(error) if error.code==ErrorCode::Unsupported=>return Ok(None),value=>value?};
 let ticket=state.remote_calls.start(consumer,&access.consumer_module,&uuid::Uuid::new_v4().to_string(),provider)?.inherit_cancellation(parent);
 let value=match invoke::call(state,&access,crate::plugin_host::remote::sources::track_params(track,raw),deadline,&ticket,&Scope::default()){Err(error) if error.code==ErrorCode::NotFound=>return Ok(None),value=>value?};
 check()?;access.check()?;crate::plugin_host::remote::covers::resolved_url(&value,access.runtime)
}

fn can_reuse_playback(path:&str,current_path:Option<&str>,buffering:bool)->bool {
 !buffering && (path.starts_with("http://") || path.starts_with("https://")) && current_path==Some(path)
}
#[cfg(test)]
mod playback_download_tests {
 #[test]
 fn only_loaded_current_audio_reuses_the_address() {
  let url="https://example.com/song.flac";
  assert!(super::can_reuse_playback(url,Some(url),false));
  assert!(!super::can_reuse_playback(url,None,false));
  assert!(!super::can_reuse_playback(url,Some(url),true));
  assert!(!super::can_reuse_playback(url,Some("https://example.com/old.flac"),false));
  assert!(!super::can_reuse_playback("plugin://provider/song",Some("plugin://provider/song"),false));
 }
}
