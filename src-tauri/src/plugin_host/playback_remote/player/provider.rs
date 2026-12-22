use super::*;
use crate::plugin_host::{commands::HostState,gateway::Binding,requests::Deadline,remote::sources,sources_remote::music as music_sources};
pub(super) fn resolve(app:&AppHandle,queue:&Arc<Mutex<PlayerBackend>>,track:&QueueTrack,provider:&str,quality:Option<&str>,deadline:Deadline,restore_origin:bool,check:&dyn Fn()->Result<(),String>)->Result<ResolvedPlaybackSource,String>{
 let host=app.state::<HostState>();
 let binding=playback_binding(&host)?;
 let selected=if restore_origin{music_sources::select_playback(&host,&binding,provider,track.source_raw.as_ref()).map_err(|error|error.message)?}else{provider.into()};
 let track_id=track.source_id.as_deref().filter(|id|!id.is_empty()).ok_or("Provider track identity is missing")?;
 let behavior=crate::plugin_host::playback_remote::behavior::read(app).map_err(|error|error.message)?;
 let active=||check().map_err(|_|crate::models::plugin_host::HostError::new(crate::models::plugin_host::ErrorCode::Cancelled,"Playback request was replaced"));
 let resolve=|quality:Option<&str>|music_sources::resolve_music(&host,&binding,&selected,track_id,track.source_raw.as_ref(),quality,deadline,&active,music_sources::Mode::Playback);
 let mut result=resolve(quality);
 if result.as_ref().err().is_some_and(|error|matches!(error.code,crate::models::plugin_host::ErrorCode::ServiceUnavailable|crate::models::plugin_host::ErrorCode::NotFound)) && behavior["qualityFallback"]!="none"{
  let qualities=music_sources::playback_qualities(&host,&binding,&selected,track_id,track.source_raw.as_ref(),deadline,&active).map_err(|error|error.message)?;
  if let Some(initial)=quality.or(qualities.default_quality.as_deref()){
   for candidate in crate::plugin_host::playback_remote::behavior::retry_order(&qualities.options,initial,behavior["qualityFallback"].as_str().unwrap_or("none")){
    check()?;deadline.check().map_err(|error|error.message)?;
    result=resolve(Some(&candidate));
    if result.is_ok() || result.as_ref().err().is_some_and(|error|!matches!(error.code,crate::models::plugin_host::ErrorCode::ServiceUnavailable|crate::models::plugin_host::ErrorCode::NotFound)){break;}
   }
  }
 }
 let resolved=result.map_err(|error|error.message)?;
 check()?;let source=resolved.url;
 let identity=&resolved.source;let origin=crate::models::plugin_host::source_origin::SourceOrigin::from_parts(&identity.plugin_id,&identity.revision,&identity.module_id,&identity.service_id,"3.0.0");
 {let mut queue=queue.lock().map_err(|error|error.to_string())?;let direct = queue.direct_track.as_ref().is_some_and(|item| item.source_provider_id.as_deref()==Some(provider) && item.source_id.as_deref()==Some(track_id));
 let items = if direct {
  let item = queue.direct_track.as_mut().unwrap();
  item.source_provider_id = Some(selected.clone());
  vec![item]
 } else {
  if selected!=provider{rebind(&mut queue,provider,&selected,&origin);}
  queue.queue_tracks.iter_mut().filter_map(StoredQueueTrack::inline_mut).collect()
 };
 for item in items{if item.source_provider_id.as_deref()==Some(&selected) && item.source_id.as_deref()==Some(track_id){item.quality=Some(serde_json::from_value(resolved.metadata["quality"].clone()).map_err(|_|"Invalid playback quality")?);item.path=source.clone();if let Some(title)=resolved.metadata["title"].as_str(){item.title=title.into();}if let Some(artists)=resolved.metadata["artists"].as_array(){item.artist=Some(artists.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" / "));}if let Some(album)=resolved.metadata["album"].as_str(){item.album=Some(album.into());}if let Some(duration)=resolved.metadata["duration"].as_f64(){item.duration=Some(duration);}if let Some(artwork)=resolved.metadata["artwork"].as_str(){item.artwork=Some(artwork.into());}item.source_raw=Some(origin.stamp(item.source_raw.as_ref()));}}}
 Ok(ResolvedPlaybackSource{source,cache_identity:None,provider_asset:None,provider_origin:Some(resolved.source)})
}
fn rebind(queue:&mut PlayerBackend,previous:&str,next:&str,origin:&crate::models::plugin_host::source_origin::SourceOrigin){
 use crate::models::plugin_host::source_origin::SourceOrigin;let mut changes=std::collections::HashMap::new();for item in queue.queue_tracks.iter_mut().filter_map(StoredQueueTrack::inline_mut){if item.source_provider_id.as_deref()!=Some(previous) || SourceOrigin::from_raw(item.source_raw.as_ref()).as_ref()!=Some(origin){continue;}let Some(old)=queue_track_plugin_source_key(item)else{continue;};item.source_provider_id=Some(next.into());if let Some(new)=queue_track_plugin_source_key(item){changes.insert(old,new);}}
 for source in &mut queue.queue_sources{if let Some(next)=changes.get(source){*source=next.clone();}}
 for source in [&mut queue.queued_next_source,&mut queue.current_source].into_iter().flatten(){if let Some(next)=changes.get(source){*source=next.clone();}}
}
pub(super) fn is_standard(provider:&str)->bool{sources::is_standard(provider)}
pub(crate) fn check_origin(app:&AppHandle,source:&crate::models::plugin_host::music_provider::SourceIdentity)->Result<(),String>{
 let host=app.state::<HostState>();let owner=playback_binding(&host)?;music_sources::check_origin(&host,&owner,source).map_err(|error|error.message)
}

fn playback_binding(host: &HostState) -> Result<Binding, String> {
 let instance = host.lifecycle.lock().map_err(|error| error.to_string())?.snapshot().into_iter()
  .find(|instance| instance.plugin_id == "mono.playback" || (instance.host_owned && instance.plugin_id == "mono.cli"))
  .ok_or("Playback plugin is unavailable")?;
 Ok(Binding { plugin_id: instance.plugin_id, instance_id: instance.instance_id, revision: instance.revision })
}

