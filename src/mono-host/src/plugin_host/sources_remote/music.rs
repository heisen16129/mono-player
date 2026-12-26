use crate::plugin_host::remote::{access::Access,delegation::Scope,invoke,sources,music};
#[derive(Clone,Copy)]pub enum Mode<'a>{Playback(Option<&'a std::sync::Arc<std::sync::atomic::AtomicBool>>),Download(&'a crate::plugin_host::remote::calls::Ticket),Remote(&'a crate::plugin_host::remote::calls::Ticket)}
use crate::{models::plugin_host::{ErrorCode,HostError,Result,music_provider::Qualities},plugin_host::{commands::HostState,gateway::Binding,requests::Deadline}};
use serde_json::{json,Value};

fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Standard media source is unavailable")}
fn capture(state:&HostState,consumer:&Binding,provider:&str,method:&str,mode:Mode<'_>)->Result<Access>{
 let db=state.domains.as_ref().ok_or_else(unavailable)?;let life=state.lifecycle.lock().map_err(|_|unavailable())?;
 let service=life.snapshot().into_iter().find(|instance|instance.plugin_id==super::SERVICE && instance.state==crate::models::plugin_host::RuntimeState::Running).ok_or_else(unavailable)?;
 life.authorize(&service.plugin_id,&service.instance_id,None)?;
 let mut registry=state.remote_services.lock().map_err(|_|unavailable())?;match mode{Mode::Download(_)=>registry.capture_music_download(db,&life,consumer,provider,method),Mode::Playback(_)=>registry.capture_music_playback(db,&life,consumer,provider,method),Mode::Remote(_)=>registry.capture_music_source(db,&life,consumer,provider,method).map(|(access,_)|access)}
}
pub fn check(state:&HostState,consumer:&Binding,provider:&str)->Result<()>{capture(state,consumer,provider,"resolve",Mode::Playback(None))?.check()}
pub fn select_playback(state:&HostState,consumer:&Binding,id:&str,raw:Option<&Value>)->Result<String>{select(state,consumer,id,raw,false)}
pub fn select_download(state:&HostState,consumer:&Binding,id:&str,raw:Option<&Value>)->Result<String>{select(state,consumer,id,raw,true)}
fn select(state:&HostState,consumer:&Binding,id:&str,raw:Option<&Value>,download:bool)->Result<String>{
 let db=state.domains.as_ref().ok_or_else(unavailable)?;let life=state.lifecycle.lock().map_err(|_|unavailable())?;let mut registry=state.remote_services.lock().map_err(|_|unavailable())?;
 let captured=if download{registry.capture_music_download(db,&life,consumer,id,"resolve")}else{registry.capture_music_playback(db,&life,consumer,id,"resolve")};match captured{Ok(_)=>Ok(id.into()),Err(error) if error.code==ErrorCode::ServiceUnavailable=>{let origin=crate::models::plugin_host::source_origin::SourceOrigin::from_raw(raw).ok_or(error)?;if !sources::matches_service_id(id,&origin.service_id){return Err(unavailable());}let id=registry.music_id_for_origin(&origin)?;if download{registry.capture_music_download(db,&life,consumer,&id,"resolve")?;}else{registry.capture_music_playback(db,&life,consumer,&id,"resolve")?;}Ok(id)},Err(error)=>Err(error)}
}
pub fn check_origin(state:&HostState,consumer:&Binding,source:&crate::models::plugin_host::music_provider::SourceIdentity)->Result<()>{let binding=Binding{plugin_id:source.plugin_id.clone(),instance_id:source.instance_id.clone(),revision:source.revision.clone()};check(state,consumer,&sources::provider_id(&binding,&source.service_id))}
pub struct ResolvedUrl {pub url:String,pub source:crate::models::plugin_host::music_provider::SourceIdentity,pub metadata:Value}
pub fn resolve_music(state:&HostState,consumer:&Binding,provider:&str,track:&str,raw:Option<&Value>,preferred:Option<&str>,deadline:Deadline,check:&dyn Fn()->Result<()>,mode:Mode<'_>)->Result<ResolvedUrl>{
 let trace_id=uuid::Uuid::new_v4().to_string();let mut trace=crate::plugin_host::playback_remote::player::diagnostics::PlaybackTrace::new(&trace_id,"provider-qualities");check()?;deadline.check()?;
 let quality=if let Some(quality)=preferred{quality.to_owned()}else{
  let access=capture(state,consumer,provider,"qualities",mode)?;let request=uuid::Uuid::new_v4().to_string();let ticket=state.remote_calls.start(consumer,&access.consumer_module,&request,provider)?;let ticket=match mode{Mode::Remote(parent)|Mode::Download(parent)=>ticket.inherit_cancellation(parent),Mode::Playback(Some(cancelled))=>ticket.inherit_cancellation_flag(cancelled.clone()),Mode::Playback(None)=>ticket};
  let value=invoke::call(state,&access,sources::track_params(track,raw),deadline,&ticket,&Scope::default())?;drop(ticket);check()?;
  let qualities:Qualities=serde_json::from_value(value).map_err(|_|HostError::invalid("Invalid provider qualities"))?;select_quality(&qualities,None)?.to_owned()
 };
 trace.step("provider-resolve-url");let access=capture(state,consumer,provider,"resolve",mode)?;let request=uuid::Uuid::new_v4().to_string();let ticket=state.remote_calls.start(consumer,&access.consumer_module,&request,provider)?;let ticket=match mode{Mode::Remote(parent)|Mode::Download(parent)=>ticket.inherit_cancellation(parent),Mode::Playback(Some(cancelled))=>ticket.inherit_cancellation_flag(cancelled.clone()),Mode::Playback(None)=>ticket};
 let value=invoke::call(state,&access,{let mut params=sources::track_params(track,raw);params["qualityId"]=json!(quality);params},deadline,&ticket,&Scope::default())?;check()?;access.check()?;
 music::validate("resolve",&value,true)?;
 let source=crate::models::plugin_host::music_provider::SourceIdentity{plugin_id:access.binding.plugin_id.clone(),instance_id:access.binding.instance_id.clone(),revision:access.binding.revision.clone(),module_id:access.provider_module.clone(),service_id:access.service.clone(),track_id:track.into(),quality_id:value["quality"]["actualQuality"].as_str().ok_or_else(unavailable)?.into()};
 let url=value["url"].as_str().ok_or_else(unavailable)?.to_owned();trace.finish();Ok(ResolvedUrl{url,source,metadata:value})
}
fn select_quality<'a>(qualities:&'a Qualities,preferred:Option<&'a str>)->Result<&'a str>{
 let selected=preferred.or(qualities.default_quality.as_deref()).ok_or_else(unavailable)?;
 qualities.options.iter().find(|quality|quality.id==selected && quality.available).map(|quality|quality.id.as_str()).ok_or_else(unavailable)
}

pub fn download_identity(state:&HostState,consumer:&Binding,provider:&str,parent:&crate::plugin_host::remote::calls::Ticket)->Result<(String,Value)>{
 let access=capture(state,consumer,provider,"resolve",Mode::Download(parent))?;access.check()?;
 let db=state.domains.as_ref().ok_or_else(unavailable)?;
 let package=crate::plugin_host::repository::get(db,&access.binding.plugin_id)?.ok_or_else(unavailable)?;
 let origin=crate::models::plugin_host::source_origin::SourceOrigin::from_parts(&access.binding.plugin_id,&access.binding.revision,&access.provider_module,&access.service,"3.0.0");
 Ok((package.manifest.name,origin.raw()))
}

pub fn playback_qualities(state:&HostState,consumer:&Binding,provider:&str,track:&str,raw:Option<&Value>,deadline:Deadline,check:&dyn Fn()->Result<()>,cancelled:&std::sync::Arc<std::sync::atomic::AtomicBool>)->Result<Qualities>{
 qualities(state,consumer,provider,track,raw,deadline,check,Mode::Playback(Some(cancelled)))
}

pub fn qualities(state:&HostState,consumer:&Binding,provider:&str,track:&str,raw:Option<&Value>,deadline:Deadline,check:&dyn Fn()->Result<()>,mode:Mode<'_>)->Result<Qualities>{
 check()?;let access=capture(state,consumer,provider,"qualities",mode)?;
 let ticket=state.remote_calls.start(consumer,&access.consumer_module,&uuid::Uuid::new_v4().to_string(),provider)?;
 let ticket=match mode{Mode::Remote(parent)|Mode::Download(parent)=>ticket.inherit_cancellation(parent),Mode::Playback(Some(cancelled))=>ticket.inherit_cancellation_flag(cancelled.clone()),Mode::Playback(None)=>ticket};
 let value=invoke::call(state,&access,sources::track_params(track,raw),deadline,&ticket,&Scope::default())?;check()?;
 music::validate("qualities",&value,true)?;serde_json::from_value(value).map_err(|_|HostError::invalid("Invalid provider qualities"))
}
