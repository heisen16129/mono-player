//! Shared source preparation, activation and state commit for every playback entry.
use crate::{models::plugin_host::{Result,ErrorCode,HostError},plugin_host::{commands::HostState,requests::authorized_all,playback_remote::{audio::AudioWorkerState,player::transport},remote::native::CallContext},workers::{manager::WorkerProcess,protocol::{methods,WorkerMessage,WorkerRequest}}};
use serde_json::{Value,json};
use tauri::Manager;
fn failed(message:String)->HostError{HostError::new(ErrorCode::ServiceUnavailable,message)}
fn uncertain(_:String)->HostError{HostError::new(ErrorCode::Conflict,"Audio command outcome is unknown")}
fn response(worker:&mut WorkerProcess,request:&WorkerRequest)->Result<Value>{
    match worker.receive_response(&request.id, |_|Ok(())).map_err(uncertain)? {
        WorkerMessage::Response{ok:true,payload,..}=>Ok(payload.unwrap_or(Value::Null)),
        WorkerMessage::Response{error:Some(error),..}=>Err(failed(error)),
        _=>Err(failed("Audio worker rejected playback".into())),
    }
}
fn guarded<T>(app:&tauri::AppHandle,context:Option<&CallContext<'_>>,prepared:&transport::Prepared,operation:impl FnOnce()->Result<T>)->Result<T>{
    if let Some(context)=context {
        let host=app.state::<HostState>();
        // Recheck the permissions for the gateway-authorized operation.
        let mut permissions: Vec<_> = context.access.permissions.iter().map(String::as_str).collect();
        if !permissions.contains(&"playback.control") {
            permissions.push("playback.control");
        }
        authorized_all(&host.lifecycle, &context.access.consumer_binding, &permissions, || {
            context.check()?;
            prepared.check(app).map_err(failed)?;
            operation()
        })
    }else{prepared.check(app).map_err(failed)?;operation()}
}
pub(crate) fn attempt(
    app: &tauri::AppHandle,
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
    let check = || {
        authorize().map_err(|error| error.message)?;
        prepared.check(app)
    };
    let (mut payload, provider_asset, provider_origin) = match prepared.resolve(app, deadline, &check) {
        Ok(source) => source,
        Err(error) => {
            authorize()?;
            return Err(failed(error));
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
    trace.step("wait-audio-worker");
    let mut worker = audio.lock_worker().map_err(failed)?;
    if let Some(reader)=reader {payload["file"]=serde_json::to_value(audio.register_file_reader(reader).map_err(failed)?).map_err(|_|failed("File descriptor unavailable".into()))?;}
    authorize()?;
    if let Some(asset)=provider_asset{audio.hold_provider_media(asset).map_err(failed)?;}
    // Large source data is inert. Only the subsequent small activation frame
    // can start audio, and it is sent under a fresh authorization check.
    let stage = WorkerRequest {
        id: token.clone(),
        method: methods::PLAYER_PREPARE_SOURCE.into(),
        payload,
    };
    trace.step("audio-prepare");
    worker
        .send_request_timed(&stage, deadline.remaining())
        .map_err(failed)?;
    response(&mut worker, &stage)?;
    trace.step("audio-activate");
    let activation = WorkerRequest {
        id: token.clone(),
        method: methods::PLAYER_ACTIVATE_SOURCE.into(),
        payload: json!({"token":token}),
    };
    if let Some(origin)=&provider_origin{crate::plugin_host::playback_remote::player::check_provider_origin(app,origin).map_err(failed)?;}
    guarded(app,context,prepared, || {
        transport::check_generation(app, generation).map_err(failed)?;
        prepared.check(app).map_err(failed)?;
        worker.send_request(&activation).map_err(uncertain)
    })?;
    let result = response(&mut worker, &activation);
    if result.is_ok(){audio.confirm_provider_media(Some(&source)).map_err(failed)?;audio.retire_file_channels(!source.starts_with("http://") && !source.starts_with("https://"),retire_delay).map_err(failed)?;}
    drop(worker);
    authorize()?;
    let state = match result {
        Ok(state) => state,
        Err(error) => {
            if let Some(identity) = cache_identity {
                audio.remove_cached_track(&identity);
            }
            return Err(error);
        }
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
        transport::check_generation(app, generation).map_err(failed)?;
        let snapshot = prepared.commit(app, event).map_err(failed)?;
        Ok(snapshot)
    });
    if result.is_ok(){
        eprintln!("[playback] playing title={:?} audio_file={:?} local_lyrics={:?} selected_lyrics={}",playing_title,audio_file,local_lyrics,serde_json::json!(selected_lyrics));
        trace.finish();
    }
    result
}
