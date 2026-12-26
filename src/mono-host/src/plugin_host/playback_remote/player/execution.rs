//! Shared source preparation, activation and state commit for every playback entry.
use crate::{models::plugin_host::{Result,ErrorCode,HostError},plugin_host::{commands::HostState,requests::authorized_all,playback_remote::{audio::AudioWorkerState,player::transport},remote::native::CallContext},workers::{manager::WorkerProcess,protocol::{methods,WorkerMessage,WorkerRequest}}};
use serde_json::{Value,json};
use super::super::fault::PlaybackFault;

fn failed(message:String)->HostError{HostError::new(ErrorCode::ServiceUnavailable,message)}
fn uncertain(_:String)->HostError{HostError::new(ErrorCode::Conflict,"Audio command outcome is unknown")}
fn response(worker:&mut WorkerProcess,request:&WorkerRequest)->Result<Value>{
    match worker.receive_response(&request.id, |_|Ok(())).map_err(uncertain)? {
        WorkerMessage::Response{ok:true,payload,..}=>Ok(payload.unwrap_or(Value::Null)),
        WorkerMessage::Response{ok:false,payload:Some(payload),error:Some(message),..}=>{
            let code=serde_json::from_value(payload["errorCode"].clone()).map_err(|_|HostError::new(ErrorCode::Internal,"Invalid playback worker error"))?;
            let details=payload.get("details").filter(|value|!value.is_null()).cloned();
            Err(HostError{code,message,details})
        },
        _=>Err(failed("Audio worker rejected playback".into())),
    }
}
fn guarded<T>(app:&crate::context::HostContext,context:Option<&CallContext<'_>>,prepared:&transport::Prepared,operation:impl FnOnce()->Result<T>)->Result<T>{
    if let Some(context)=context {
        let host=app.state::<HostState>();
        // Recheck the permissions for the gateway-authorized operation.
        let mut permissions: Vec<_> = context.access.permissions.iter().map(String::as_str).collect();
        if !permissions.contains(&"playback.control") {
            permissions.push("playback.control");
        }
        authorized_all(&host.lifecycle, &context.access.consumer_binding, &permissions, || {
            context.check()?;
            prepared.check(app).map_err(PlaybackFault::into_host)?;
            operation()
        })
    }else{prepared.check(app).map_err(PlaybackFault::into_host)?;operation()}
}
// The pending worker token belongs only to this playback request. Cancelling
// it must not stop a newer source or close its file channel.
struct StageGuard<'a>{audio:&'a AudioWorkerState,token:String,armed:bool,file_token:Option<String>}
impl Drop for StageGuard<'_>{fn drop(&mut self){
    if self.armed{if let Ok(mut worker)=self.audio.lock_worker(){let _=worker.request(&WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:methods::PLAYER_CANCEL_SOURCE.into(),payload:json!({"token":self.token})});}}
    if self.armed{if let Some(token)=self.file_token.as_deref(){self.audio.discard_file_channel(token);}}
}}
pub fn attempt(
    app: &crate::context::HostContext,
    context: Option<&crate::plugin_host::remote::native::CallContext<'_>>,
    prepared: &transport::Prepared,
    request_id: &str,
    fade:Option<(bool,Option<u64>)>,
) -> Result<super::QueueSnapshot> {
    let mut trace=crate::plugin_host::playback_remote::player::diagnostics::PlaybackTrace::new(request_id,"resolve-source");
    let deadline=context.map_or_else(||crate::plugin_host::requests::Deadline::after(std::time::Duration::from_secs(120)),|context|context.deadline);
    let audio = app.state::<AudioWorkerState>();
    let generation = prepared.generation;
    let authorize = || guarded(app,context,prepared,||Ok(()));
    let check = || authorize().map_err(PlaybackFault::from);
    let (mut payload, provider_asset, provider_origin) = match prepared.resolve(app, deadline, &check) {
        Ok(source) => source,
        Err(error) => {
            authorize()?;
            return Err(error.into_host());
        }
    };
    if let Some((fade,duration))=fade {payload["fade"]=json!(fade);payload["fadeDurationMs"]=json!(duration);}
    trace.step("source-ready");
    let provider_origin=provider_origin.or_else(||provider_asset.as_ref().map(|asset|asset.receipt.source.clone()));
    let retire_delay=if payload["fade"].as_bool().unwrap_or(false){payload["fadeDurationMs"].as_u64().unwrap_or(700)+1000}else{0};
    let cache_identity = payload
        .get("cacheIdentity")
        .filter(|value| !value.is_null())
        .and_then(|value| serde_json::from_value(value.clone()).ok());
    let source = payload["source"]
        .as_str()
        .ok_or_else(|| failed(String::new()))?
        .to_string();
    authorize()?;
    let token = uuid::Uuid::new_v4().to_string();
    payload["token"] = json!(token);
    trace.step("open-source-file");
    let reader=if !source.starts_with("http://") && !source.starts_with("https://") {Some(crate::plugin_host::playback_remote::player::files::open(app,&source).map_err(failed)?)}else{None};
    let mut pending=StageGuard{audio:&audio,token:token.clone(),armed:false,file_token:None};
    trace.step("wait-audio-worker");
    let mut worker = audio.lock_worker().map_err(failed)?;
    authorize()?;
    if let Some(reader)=reader {
        let descriptor=audio.register_file_reader(reader).map_err(failed)?;
        pending.file_token=Some(descriptor.token.clone());
        pending.armed=true;
        payload["file"]=serde_json::to_value(descriptor).map_err(|_|failed("File descriptor unavailable".into()))?;
    }
    // The worker acknowledges staging promptly. For an online source its
    // in-process preparation thread, not the command loop, opens HTTP and
    // decodes. Let other playback requests use the pipe between status polls.
    let stage=WorkerRequest{id:token.clone(),method:methods::PLAYER_PREPARE_SOURCE.into(),payload};
    trace.step("audio-prepare");
    pending.armed=true;
    guarded(app,context,prepared,||worker.send_request_timed(&stage,deadline.remaining()).map_err(failed))?;
    let prep_result=|result:Result<Value>|match result{
        Ok(value)=>Ok(value),Err(error)=>{
            // A corrupt completed cache can fail during preparation, not just
            // activation. Never invalidate a cache on a superseded request.
            authorize()?;
            if !matches!(error.code,ErrorCode::Conflict|ErrorCode::Cancelled){if let Some(identity)=cache_identity.as_ref(){audio.remove_cached_track(identity);}}
            Err(error)
        }
    };
    let mut status=prep_result(response(&mut worker,&stage))?;
    while status["ready"]!=true {
        drop(worker);
        authorize()?;deadline.check()?;
        std::thread::sleep(std::time::Duration::from_millis(20).min(deadline.remaining()));
        authorize()?;
        worker=audio.lock_worker().map_err(failed)?;
        let poll=WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:methods::PLAYER_SOURCE_STATE.into(),payload:json!({"token":token})};
        guarded(app,context,prepared,||worker.send_request_timed(&poll,deadline.remaining()).map_err(failed))?;
        status=prep_result(response(&mut worker,&poll))?;
    }
    trace.step("audio-activate");
    let activation=WorkerRequest{id:token.clone(),method:methods::PLAYER_ACTIVATE_SOURCE.into(),payload:json!({"token":token})};
    if let Some(origin)=&provider_origin{crate::plugin_host::playback_remote::player::check_provider_origin(app,origin).map_err(failed)?;}
    authorize()?;
    if let Some(asset)=provider_asset{audio.hold_provider_media(asset).map_err(failed)?;}
    guarded(app,context,prepared,||{
        transport::check_generation(app,generation).map_err(PlaybackFault::into_host)?;
        prepared.check(app).map_err(PlaybackFault::into_host)?;
        worker.send_request(&activation).map_err(uncertain)
    })?;
    let result=response(&mut worker,&activation);
    if result.is_ok(){
        // Once activated, media/file ownership belongs to the active source,
        // even if the destination is replaced before the queue commit.
        pending.armed=false;
        audio.confirm_provider_media(Some(&source)).map_err(failed)?;
        audio.retire_file_channels(!source.starts_with("http://")&&!source.starts_with("https://"),retire_delay).map_err(failed)?;
    }else if result.as_ref().err().is_some_and(|e|e.code==ErrorCode::Conflict){pending.armed=false;}
    drop(worker);
    authorize()?;
    let state=match result{
        Ok(state)=>state,
        Err(error)=>{if error.code!=ErrorCode::Cancelled{if let Some(identity)=cache_identity{audio.remove_cached_track(&identity);}}return Err(error);}
    };
    let event = prepared
        .event(app, &source, state.get("duration").and_then(Value::as_f64))
        .map_err(failed)?;
    let playing_title=event.track.as_ref().map(|track|track.title.clone()).unwrap_or_else(||source.clone());
    let audio_file=if std::path::Path::new(&source).is_absolute(){std::path::Path::new(&source).file_name().map(|name|name.to_string_lossy().into_owned())}else{None};
    let local_lyrics:Vec<String>=event.track.as_ref().and_then(|track|track.lyrics.as_ref()).map(|bundle|bundle.lyrics.iter().filter_map(|variant|variant.source_url.as_deref()).filter(|path|std::path::Path::new(path).is_absolute()).filter_map(|path|std::path::Path::new(path).file_name()).map(|name|name.to_string_lossy().into_owned()).collect()).unwrap_or_default();
    let selected_lyrics=event.track.as_ref().and_then(|track|track.lyrics.as_ref()).and_then(|bundle| {
        bundle.lyrics.iter().find(|variant|Some(variant.format.as_str())==bundle.default_format.as_deref()).or_else(||bundle.lyrics.first())
    }).map(|variant|serde_json::json!({"format":variant.format,"file":variant.source_url.as_deref().filter(|path|std::path::Path::new(path).is_absolute()).and_then(|path|std::path::Path::new(path).file_name()).map(|name|name.to_string_lossy().into_owned())}));
    trace.step("commit-queue");
    let result=guarded(app,context,prepared, || {
        transport::check_generation(app, generation).map_err(PlaybackFault::into_host)?;
        let snapshot = prepared.commit(app, event).map_err(PlaybackFault::into_host)?;
        Ok(snapshot)
    });
    if result.is_ok(){
        eprintln!("[playback] playing title={:?} audio_file={:?} local_lyrics={:?} selected_lyrics={}",playing_title,audio_file,local_lyrics,serde_json::json!(selected_lyrics));
        trace.finish();
    }
    result
}
