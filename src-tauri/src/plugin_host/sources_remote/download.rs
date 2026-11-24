use crate::{downloads::{DownloadTrackRequest,ResolvedDownloadTrackRequest,track_lyrics_variant},models::{TrackLyrics,plugin_host::{ErrorCode,HostError,Result,source_download::DownloadMusic}},plugin_host::{commands::HostState,gateway::Binding,requests::{Deadline,authorized_all},remote::{sources,media_cache::Asset,calls::Ticket,native::CallContext,invoke,delegation::Scope}}};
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
  return enqueue(app,DownloadTrackRequest{task_id:None,download_dir:input.download_dir,track,preferred_quality:input.quality_id,quality_fallback:input.quality_fallback,lyric_format:input.lyric_format,track_lyrics:input.track_lyrics},context);
 }
 let source_id=input.source_id.as_deref().filter(|id|!id.is_empty()).ok_or_else(||HostError::invalid("Missing music source identity"))?.to_owned();
 let track_id=input.track_id.as_deref().filter(|id|!id.is_empty()).ok_or_else(||HostError::invalid("Missing source track identity"))?.to_owned();
 if input.title.is_some(){return Err(HostError::invalid("Title is only used for URL downloads; source metadata belongs in track"));}

 let (name,origin)=super::music::download_identity(&host,&context.access.consumer_binding,&source_id,context.ticket)?;
 let mut track=match input.track{Some(track)=>{
  if track.source_provider_id.as_deref()!=Some(source_id.as_str()) || track.source_id.as_deref()!=Some(track_id.as_str()){return Err(HostError::invalid("Download track does not match its source"));}track
 },None=>serde_json::from_value(json!({"id":0,"path":format!("plugin://{}/{}",source_id,track_id),"title":track_id})).map_err(|_|HostError::invalid("Cannot create download track"))?};
 track.source_provider_id=Some(source_id);track.source_id=Some(track_id);track.source_name=Some(name);track.source_raw=Some(crate::models::plugin_host::source_origin::SourceOrigin::from_raw(Some(&origin)).unwrap().stamp(track.source_raw.as_ref()));
 enqueue(app,DownloadTrackRequest{task_id:None,download_dir:input.download_dir,track,preferred_quality:input.quality_id,quality_fallback:input.quality_fallback,lyric_format:input.lyric_format,track_lyrics:input.track_lyrics},context)
}
pub(crate) fn enqueue(app:&tauri::AppHandle,request:DownloadTrackRequest,context:&CallContext<'_>)->Result<Value>{
 let host=app.state::<HostState>();let binding=&context.access.consumer_binding;
 crate::plugin_host_core::downloads_enqueue::enqueue_prepared(app,request,context,|request|prepare(app,binding,request,context.deadline,context.ticket,&||authorized_all(&host.lifecycle,binding,PERMISSIONS,||context.check())))
}
pub(crate) fn prepare(app:&tauri::AppHandle,binding:&Binding,request:&mut DownloadTrackRequest,deadline:Deadline,parent:&Ticket,check:&dyn Fn()->Result<()>)->Result<(ResolvedDownloadTrackRequest,Option<Asset>)>{
 let standard=request.track.source_provider_id.as_deref().is_some_and(sources::is_standard);
 if !standard{return crate::downloads::resolve_download_track_request(app,request.clone()).map(|value|(value,None)).map_err(|message|HostError::new(ErrorCode::ServiceUnavailable,message));}
 let host=app.state::<HostState>();
 let provider=super::music::select_download(&host,binding,request.track.source_provider_id.as_deref().unwrap(),request.track.source_raw.as_ref())?;
 let track_id=request.track.source_id.clone().ok_or_else(||HostError::invalid("Missing provider track identity"))?;
 let music=download_stage("获取歌曲下载地址",||super::music::resolve_music(&host,binding,&provider,&track_id,request.track.source_raw.as_ref(),request.preferred_quality.as_deref().map(str::trim).filter(|quality|!quality.is_empty()),deadline,check,super::music::Mode::Download(parent)))?;check()?;
 let track=&mut request.track;
 track.source_provider_id=Some(provider.clone());
 track.source_raw=Some(crate::models::plugin_host::source_origin::SourceOrigin::from_parts(&music.source.plugin_id,&music.source.revision,&music.source.module_id,&music.source.service_id,"3.0.0").stamp(track.source_raw.as_ref()));
 if let Some(title)=music.metadata["title"].as_str(){track.title=title.into();}
 if let Some(artists)=music.metadata["artists"].as_array(){track.artist=Some(artists.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" / "));}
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
 track.artwork=track.associated_artwork.clone().or(track.artwork.clone()).filter(|url|!url.trim().is_empty()).or_else(||music.metadata["artwork"].as_str().filter(|url|!url.trim().is_empty()).map(str::to_owned));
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
 let access=(||{let storage=state.catalog.lock().map_err(|_|unavailable())?;let life=state.lifecycle.lock().map_err(|_|unavailable())?;state.remote_services.lock().map_err(|_|unavailable())?.capture_download_cover(storage.as_ref().ok_or_else(unavailable)?,&life,consumer,provider)})();
 let access=match access{Err(error) if error.code==ErrorCode::Unsupported=>return Ok(None),value=>value?};
 let ticket=state.remote_calls.start(consumer,&access.consumer_module,&uuid::Uuid::new_v4().to_string(),provider)?.inherit_cancellation(parent);
 let value=match invoke::call(state,&access,crate::plugin_host::remote::sources::track_params(track,raw,None,false),deadline,&ticket,&Scope::default()){Err(error) if error.code==ErrorCode::NotFound=>return Ok(None),value=>value?};
 check()?;access.check()?;crate::plugin_host::remote::covers::resolved_url(&value,access.runtime)
}
