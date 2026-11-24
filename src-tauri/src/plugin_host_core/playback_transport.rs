use crate::{
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    player::transport::{self, Operation},
    plugin_host::{
        commands::HostState,
        requests::authorized_all,
    },
    workers::{
        audio::AudioWorkerState,
        manager::WorkerProcess,
        protocol::{methods, WorkerMessage, WorkerRequest},
    },
};
use serde_json::{json, Value};
use tauri::Manager;

fn failed(message: String) -> HostError {
    match message.as_str() {
        "Playback request was replaced."
        | "No active audio to resume."
        | "No playable queue source."
        | "No next queue source."
        | "No previous queue source."
        | "Audio file does not exist." => HostError::new(ErrorCode::ServiceUnavailable, message),
        "Playback quality is required." => HostError::invalid(message),
        _ => HostError::new(ErrorCode::ServiceUnavailable, "Playback transport failed"),
    }
}

fn uncertain(_: String) -> HostError {
    HostError::new(ErrorCode::Conflict, "Audio command outcome is unknown")
}

fn response(worker: &mut WorkerProcess, request: &WorkerRequest) -> Result<Value> {
    match worker
        .receive_response(&request.id, |_| Ok(()))
        .map_err(uncertain)?
    {
        WorkerMessage::Response {
            ok: true, payload, ..
        } => Ok(payload.unwrap_or(Value::Null)),
        WorkerMessage::Response {
            error: Some(error), ..
        } => Err(failed(error)),
        _ => Err(failed(String::new())),
    }
}

struct WatchRecovery<'a> {
    app: &'a tauri::AppHandle,
    generation: u64,
    armed: bool,
}
impl Drop for WatchRecovery<'_> {
    fn drop(&mut self) {
        if self.armed {
            transport::resumed(self.app, self.generation);
        }
    }
}

pub(super) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let operation: Operation =
        serde_json::from_value(json!({"method":request.method,"params":request.params}))
            .map_err(|_| HostError::invalid("Invalid playback transport parameters"))?;
    let host = app.state::<HostState>();
    let permissions = &["playback.read", "playback.control", "playback.queue.write"];
    let authorize = |generation: Option<u64>| {
        authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            if let Some(generation) = generation {
                transport::check_generation(app, generation).map_err(failed)?;
            }
            Ok(())
        })
    };
    authorize(None)?;
    let audio = app.state::<AudioWorkerState>();
    let mut expected_resume_generation = None;
    if matches!(&operation, Operation::Resume {}) {
        let generation = authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            crate::player::control::generation(app, false).map_err(failed)
        })?;
        expected_resume_generation = Some(generation);
        let mut worker = audio.lock_worker().map_err(failed)?;
        let state = WorkerRequest {
            id: uuid::Uuid::new_v4().to_string(),
            method: methods::PLAYER_STATE.into(),
            payload: json!({}),
        };
        authorize(Some(generation))?;
        worker.send_request(&state).map_err(failed)?;
        let state = response(&mut worker, &state)?;
        authorize(Some(generation))?;
        if state
            .get("currentPath")
            .is_some_and(|path| path.is_string())
        {
            let resume = WorkerRequest {
                id: uuid::Uuid::new_v4().to_string(),
                method: methods::PLAYER_RESUME.into(),
                payload: json!({}),
            };
            authorized_all(&host.lifecycle, binding, permissions, || {
                context.check()?;
                transport::check_generation(app, generation).map_err(failed)?;
                worker.send_request(&resume).map_err(failed)
            })?;
            let result = response(&mut worker, &resume);
            drop(worker);
            authorize(Some(generation))?;
            result?;
            transport::resumed(app, generation);
            return Ok(Value::Null);
        }
    }
    let switching_track = matches!(&operation, Operation::Start { .. } | Operation::Next {} | Operation::Previous {});
    let mut prepared = authorized_all(&host.lifecycle, binding, permissions, || {
        context.check()?;
        if let Some(generation) = expected_resume_generation {
            transport::check_generation(app, generation).map_err(failed)?;
        }
        transport::select(app, operation).map_err(failed)
    })?;
    let generation = prepared.generation;
    let mut recovery = WatchRecovery {
        app,
        generation,
        armed: true,
    };
    let behavior=crate::plugin_host::playback_behavior_service::read(app)?;
    if switching_track && !behavior["crossfadePlayback"].as_bool().unwrap_or(false) {
        let mut worker = audio.lock_worker().map_err(failed)?;
        let pause = WorkerRequest {
            id: uuid::Uuid::new_v4().to_string(),
            method: methods::PLAYER_PAUSE.into(),
            payload: json!({"fade":behavior["fadePlayback"].as_bool().unwrap_or(false)}),
        };
        authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            prepared.check(app).map_err(failed)?;
            worker.send_request(&pause).map_err(uncertain)
        })?;
        let paused = response(&mut worker, &pause);
        drop(worker);
        authorize(Some(generation))?;
        paused?;
    }
    let mut remaining = prepared.track_count().max(1);
    loop {
        let result = attempt(app, context, &prepared, &request.request_id);
        if let Err(error)=&result { eprintln!("[playback] trace={} method={} failed code={:?}",request.request_id,request.method,error.code); }
        if matches!(&result,Err(error) if error.code==ErrorCode::Conflict) {
            return result;
        }
        match result {
            Ok(snapshot) => {
                recovery.armed = false;
                crate::player::session::save_logged(app);
                return Ok(if request.method == "playback.resume" {
                    Value::Null
                } else {
                    snapshot
                });
            }
            Err(error) => {
                if error.code == ErrorCode::Conflict {
                    return Err(error);
                }
                authorize(Some(generation))?;
                prepared.check(app).map_err(failed)?;
                remaining = remaining.saturating_sub(1);
                if remaining > 0 && prepared.advance_after_failure(app).map_err(failed)? {
                    continue;
                }
                let mut worker = audio.lock_worker().map_err(failed)?;
                let stop = WorkerRequest {
                    id: uuid::Uuid::new_v4().to_string(),
                    method: methods::PLAYER_STOP.into(),
                    payload: json!({"fade":behavior["fadePlayback"].as_bool().unwrap_or(false)}),
                };
                authorized_all(&host.lifecycle, binding, permissions, || {
                    context.check()?;
                    prepared.check(app).map_err(failed)?;
                    worker.send_request(&stop).map_err(failed)
                })?;
                let stopped = response(&mut worker, &stop);
                if stopped.is_ok(){audio.confirm_provider_media(None).map_err(failed)?;}
                drop(worker);
                authorized_all(&host.lifecycle, binding, permissions, || {
                    context.check()?;
                    prepared.check(app).map_err(failed)?;
                    stopped?;
                    crate::player::control::commit(app, generation, None, true).map_err(failed)
                })?;
                return Err(error);
            }
        }
    }
}

fn attempt(
    app: &tauri::AppHandle,
    context: &crate::plugin_host::remote::native::CallContext<'_>,
    prepared: &transport::Prepared,
    request_id: &str,
) -> Result<Value> {
    let mut trace=crate::player::diagnostics::PlaybackTrace::new(request_id,"resolve-source");
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let host = app.state::<HostState>();
    let audio = app.state::<AudioWorkerState>();
    let permissions = &["playback.read", "playback.control", "playback.queue.write"];
    let generation = prepared.generation;
    let authorize = || {
        authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            prepared.check(app).map_err(failed)
        })
    };
    let check = || {
        authorize().map_err(|error| error.message)?;
        prepared.check(app)
    };
    let (mut payload,provider_asset,provider_origin) = prepared.resolve(app, deadline, &check).map_err(failed)?;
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
    let reader=if !source.starts_with("http://") && !source.starts_with("https://") {Some(crate::player::files::open(app,&source).map_err(failed)?)}else{None};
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
    if let Some(origin)=&provider_origin{crate::player::check_provider_origin(app,origin).map_err(failed)?;}
    authorized_all(&host.lifecycle, binding, permissions, || {
        context.check()?;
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
    trace.step("commit-queue");
    let result=authorized_all(&host.lifecycle, binding, permissions, || {
        context.check()?;
        transport::check_generation(app, generation).map_err(failed)?;
        let snapshot = prepared.commit(app, event).map_err(failed)?;
        serde_json::to_value(snapshot).map_err(|_| failed(String::new()))
    });
    if result.is_ok(){trace.finish();}
    result
}
