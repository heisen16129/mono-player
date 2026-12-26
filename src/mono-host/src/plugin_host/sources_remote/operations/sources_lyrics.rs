use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,requests::{authorized_all}}};
use serde_json::Value;

#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Input {source_id:String,track_id:String,playback_guard:Option<Guard>,source_raw:Option<Value>}
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Guard {provider_id:String,source_id:String}
fn input(value:Value)->Result<(String,String,Input)>{
    let input:Input=serde_json::from_value(value).map_err(|_|HostError::invalid("Invalid source lyrics parameters"))?;
    let provider=input.source_id.clone();let id=input.track_id.clone();
    if provider.is_empty() || id.is_empty() || id.len()>4096{return Err(HostError::invalid("Invalid source lyrics track"));}
    if provider.len()>256 || input.playback_guard.as_ref().is_some_and(|guard|guard.provider_id!=provider || guard.source_id!=id){return Err(HostError::invalid("Playback guard does not match source track"));}
    Ok((provider,id,input))
}
pub fn dispatch(app:&crate::context::HostContext,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let (provider,id,input)=input(request.params.clone())?;
    let host=app.state::<HostState>();
    let active=||{
        authorized_all(&host.lifecycle,binding,&["sources.lyrics"],||context.check())?;
        if let Some(guard)=&input.playback_guard{
            if !crate::plugin_host::playback_remote::player::is_current_plugin_queue_track(app,&guard.provider_id,&guard.source_id).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Playback state is unavailable"))?{return Err(crate::plugin_host::playback_remote::fault::PlaybackFault::superseded("lyrics-source-changed").into_host());}
        }Ok(())
    };
    active()?;
    let captured=crate::plugin_host::remote::sources::capture_lyrics(&host,binding,&provider,"resolve");
    let provider=match captured {
        Ok(_)=>provider,
        Err(error) if error.code==ErrorCode::ServiceUnavailable=>{
            let origin=crate::models::plugin_host::source_origin::SourceOrigin::from_raw(input.source_raw.as_ref()).ok_or(error)?;
            if !crate::plugin_host::remote::sources::matches_service_id(&provider,&origin.service_id){return Err(HostError::invalid("Saved source identity does not match"));}
            host.remote_services.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Source registry is unavailable"))?.music_id_for_origin(&origin)?
        },
        Err(error)=>return Err(error),
    };
    let (guard,_)=crate::plugin_host::remote::sources::capture_lyrics(&host,binding,&provider,"resolve")?;guard.check()?;
    let domains=app.state::<crate::plugin_host::storage::domain::Domains>();
    use crate::models::{sqlite_domain::Owner,storage_memory::{MemoryDomain,MemorySlot}};
    if input.playback_guard.is_none(){domains.invalidate_memory(Owner::Host,MemoryDomain::Lyrics)?;}
    let key=serde_json::json!([binding.plugin_id,binding.instance_id,guard.binding.plugin_id,guard.binding.instance_id,guard.binding.revision,guard.provider_module,provider,id]);
    let result=domains.cached(Owner::Host,MemorySlot::SourceLyrics,key,&crate::plugin_host::storage::sqlite::Control::from_remote(context),||{
        let reply=crate::plugin_host::remote::sources::call_lyrics(&host,binding,&provider,"resolve",crate::plugin_host::remote::sources::track_params(&id,input.source_raw.as_ref()),deadline,context.ticket)?;active()?;guard.check()?;
        if reply.data.is_null(){return Ok(Value::Null);}
        Ok(serde_json::json!({"providerId":provider,"providerName":reply.name,"trackId":id,"lyrics":reply.data["lyrics"],"defaultFormat":reply.data["defaultFormat"]}))
    })?;active()?;guard.check()?;Ok(result)
}

