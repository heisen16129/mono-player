use crate::models::plugin_host::ErrorCode;
use crate::plugin_host::playback_remote::fault::PlaybackFault;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::Request;
use crate::models::plugin_host::Result;
use crate::plugin_host::playback_remote::player::transport;
use crate::plugin_host::playback_remote::player::transport::Operation;
use crate::plugin_host::playback_remote::player::queue_source::{CollectionGuard, QueueOrigin};
use crate::plugin_host::commands::HostState;
use crate::plugin_host::requests::authorized_all;
use crate::plugin_host::playback_remote::audio::AudioWorkerState;
use crate::workers::manager::WorkerProcess;
use crate::workers::protocol::methods;
use crate::workers::protocol::WorkerMessage;
use crate::workers::protocol::WorkerRequest;
use serde_json::{json, Value};


fn failed(message: String) -> HostError {
    match message.as_str() {
        "No active audio to resume."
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
    app: &'a crate::context::HostContext,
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

pub fn dispatch(app:&crate::context::HostContext,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    dispatch_collection(app, request, context, None, None, None).map(|(value, _)| value)
}

pub fn dispatch_collection(
    app: &crate::context::HostContext,
    request: &Request,
    context: &crate::plugin_host::remote::native::CallContext<'_>,
    origin: Option<QueueOrigin>,
    guard: Option<CollectionGuard>,
    operation: Option<Operation>,
) -> Result<(Value, Option<(u64, u64)>)> {
    let binding=&context.access.consumer_binding;
    let toggle = request.method == "playback.toggle";
    let behavior = crate::plugin_host::playback_remote::behavior::read(app)?;
    let mut params = request.params.clone();
    if request.method == "playback.start" {
        let fields = params.as_object_mut().ok_or_else(|| HostError::invalid("Invalid playback parameters"))?;
        for (key, fallback) in [
            ("seamlessPlayback", behavior["seamlessPlayback"].clone()),
            ("crossfadePlayback", behavior["crossfadePlayback"].clone()),
            ("crossfadeDurationMs", json!(3000)),
        ] {
            fields.entry(key).or_insert(fallback);
        }
    }
    let operation: Operation = match operation {
        Some(operation) => operation,
        None => serde_json::from_value(json!({"method":if toggle { "playback.resume" } else { &request.method },"params":params}))
            .map_err(|_| HostError::invalid("Invalid playback transport parameters"))?,
    };
    let host = app.state::<HostState>();
    let permissions: &[&str] = if toggle {
        &["playback.control"]
    } else if matches!(&operation, Operation::Next {} | Operation::RandomNext {} | Operation::Previous {}) {
        &["playback.read", "playback.control"]
    } else {
        &["playback.read", "playback.control", "playback.queue.write"]
    };
    let authorize = |generation: Option<u64>| {
        authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            if let Some(generation) = generation {
                transport::check_generation(app, generation).map_err(PlaybackFault::into_host)?;
            }
            Ok(())
        })
    };
    authorize(None)?;
    eprintln!(
        "[playback] trace={} origin=request method={} caller={} module={}",
        request.request_id, request.method, binding.plugin_id, context.access.consumer_module,
    );
    let audio = app.state::<AudioWorkerState>();
    let mut expected_resume_generation = None;
    if matches!(&operation, Operation::Resume {}) {
        let generation = authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            crate::plugin_host::playback_remote::player::control::generation(app, false).map_err(failed)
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
            let pause = toggle && state["isPlaying"].as_bool().ok_or_else(|| failed(String::new()))?;
            let resume = WorkerRequest {
                id: uuid::Uuid::new_v4().to_string(),
                method: if pause { methods::PLAYER_PAUSE } else { methods::PLAYER_RESUME }.into(),
                payload: if pause { json!({"fade": behavior["fadePlayback"].as_bool().unwrap_or(false)}) } else { json!({}) },
            };
            authorized_all(&host.lifecycle, binding, permissions, || {
                context.check()?;
                transport::check_generation(app, generation).map_err(PlaybackFault::into_host)?;
                worker.send_request(&resume).map_err(failed)
            })?;
            let result = response(&mut worker, &resume);
            drop(worker);
            authorize(Some(generation))?;
            result?;
            if !pause {
                transport::resumed(app, generation);
            }
            if toggle {
                if let Ok(mut snapshot) = audio.state() {
                    snapshot.audio_frame = None;
                    let _ = crate::plugin_host::service_events::emit(app, "state", &snapshot);
                }
            }
            return Ok((Value::Null, None));
        }
    }
    let switching_track = matches!(&operation, Operation::Start { .. } | Operation::RestartCollection {} | Operation::Play { .. } | Operation::Next {} | Operation::RandomNext {} | Operation::Previous {} | Operation::Index { .. });
    let returns_queue = !matches!(&operation, Operation::Resume {} | Operation::RestartCollection {} | Operation::Play { .. } | Operation::Next {} | Operation::RandomNext {} | Operation::Previous {});
    let mut prepared = authorized_all(&host.lifecycle, binding, permissions, || {
        context.check()?;
        if let Some(generation) = expected_resume_generation {
            transport::check_generation(app, generation).map_err(PlaybackFault::into_host)?;
        }
        transport::select_for_collection(app, operation, guard, origin).map_err(PlaybackFault::into_host)
    })?;
    let generation = prepared.generation;
    let mut recovery = WatchRecovery {
        app,
        generation,
        armed: true,
    };
    let crossfade = params["crossfadePlayback"].as_bool().or_else(|| behavior["crossfadePlayback"].as_bool()).unwrap_or(false);
    let fade = crossfade || behavior["fadePlayback"].as_bool().unwrap_or(false);
    let duration = if crossfade { params["crossfadeDurationMs"].as_u64().unwrap_or(3000) } else { 700 };
    if switching_track && !crossfade {
        let mut worker = audio.lock_worker().map_err(failed)?;
        let pause = WorkerRequest {
            id: uuid::Uuid::new_v4().to_string(),
            method: methods::PLAYER_PAUSE.into(),
            payload: json!({"fade":behavior["fadePlayback"].as_bool().unwrap_or(false)}),
        };
        authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            prepared.check(app).map_err(PlaybackFault::into_host)?;
            worker.send_request(&pause).map_err(uncertain)
        })?;
        let paused = response(&mut worker, &pause);
        drop(worker);
        authorize(Some(generation))?;
        paused?;
    }
    let mut remaining = if request.method == "playback.play" { 1 } else { prepared.track_count().max(1) };
    loop {
        let result = crate::plugin_host::playback_remote::player::execution::attempt(
            app, Some(context), &prepared, &request.request_id, Some((fade, Some(duration))),
        );
        if let Err(error)=&result { eprintln!("[playback] trace={} method={} failed code={:?}",request.request_id,request.method,error.code); }
        match result {
            Ok(snapshot) => {
                recovery.armed = false;
                crate::plugin_host::playback_remote::player::session::save_logged(app);
                let value = if returns_queue {
                    serde_json::to_value(snapshot).map_err(|_| failed("Invalid playback snapshot".into()))?
                } else {
                    Value::Null
                };
                return Ok((value, Some(prepared.committed_version())));
            }
            Err(error) => {
                if matches!(error.code, ErrorCode::Conflict|ErrorCode::Cancelled) {
                    return Err(error);
                }
                authorize(Some(generation))?;
                prepared.check(app).map_err(PlaybackFault::into_host)?;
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
                    prepared.check(app).map_err(PlaybackFault::into_host)?;
                    worker.send_request(&stop).map_err(failed)
                })?;
                let stopped = response(&mut worker, &stop);
                if stopped.is_ok(){audio.confirm_provider_media(None).map_err(failed)?;}
                drop(worker);
                authorized_all(&host.lifecycle, binding, permissions, || {
                    context.check()?;
                    prepared.check(app).map_err(PlaybackFault::into_host)?;
                    stopped?;
                    prepared.commit_failed(app).map_err(PlaybackFault::into_host)
                })?;
                recovery.armed = false;
                return Err(error);
            }
        }
    }
}
