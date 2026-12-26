use super::*;
use crate::workers::protocol::{methods, WorkerMessage, WorkerRequest};
use std::sync::mpsc::{self, Receiver, TryRecvError};

struct PreparedNext {
    prepared: transport::Prepared,
    payload: Value,
    source: String,
    origin: Option<crate::models::plugin_host::music_provider::SourceIdentity>,
}
struct Pending {
    app: AppHandle,
    next: PreparedNext,
    token: String,
    file_token: Option<String>,
    committed: bool,
}
impl Drop for Pending {
    fn drop(&mut self) {
        if self.committed {
            return;
        }
        let audio = self.app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>();
        let _ = request(
            &audio,
            methods::PLAYER_CANCEL_TRANSITION,
            json!({"token":self.token}),
        );
        if let Some(token) = self.file_token.as_deref() {
            audio.discard_file_channel(token);
        }
    }
}
#[derive(Default)]
pub(super) struct Automatic {
    preparing: Option<Receiver<Result<Option<PreparedNext>, String>>>,
    pending: Option<Pending>,
    attempted: bool,
    options: Option<(bool, bool)>,
}
fn request(
    audio: &crate::plugin_host::playback_remote::audio::AudioWorkerState,
    method: &str,
    payload: Value,
) -> Result<Value, String> {
    let command = WorkerRequest {
        id: uuid::Uuid::new_v4().to_string(),
        method: method.into(),
        payload,
    };
    match audio.lock_worker()?.request(&command)? {
        WorkerMessage::Response {
            ok: true, payload, ..
        } => Ok(payload.unwrap_or(Value::Null)),
        WorkerMessage::Response {
            error: Some(error), ..
        } => Err(error),
        _ => Err("Audio transition outcome unknown".into()),
    }
}
impl Automatic {
    pub(super) fn validate(&mut self, app: &AppHandle) -> Result<(), String> {
        let settings = crate::plugin_host::playback_remote::behavior::read(app)
            .map_err(|error| error.message)?;
        let options = (
            settings["seamlessPlayback"].as_bool().unwrap_or(false),
            settings["crossfadePlayback"].as_bool().unwrap_or(false),
        );
        if self.options != Some(options) {
            self.pending = None;
            self.preparing = None;
            self.attempted = false;
            self.options = Some(options);
        }
        if crate::plugin_host::sleep_timer_remote::sleep_timer::finish_track_pending(app) {
            self.pending = None;
            self.preparing = None;
            return Ok(());
        }
        if let Some(pending) = self.pending.as_ref() {
            let valid = pending.next.prepared.check(app).map_err(|error|error.to_string()).and_then(|_| {
                if let Some(origin) = pending.next.origin.as_ref() {
                    provider::check_origin(app, origin)
                } else {
                    Ok(())
                }
            });
            if let Err(error) = valid {
                self.pending = None;
                self.attempted = false;
                return Err(error);
            }
        }
        Ok(())
    }
    // Returns true after commit; the commit starts the watcher for the new track.
    pub(super) fn tick(
        &mut self,
        app: &AppHandle,
        snapshot: &PlayerSnapshot,
    ) -> Result<bool, String> {
        let options = self.options.unwrap_or((false, false));
        if crate::plugin_host::sleep_timer_remote::sleep_timer::finish_track_pending(app) {
            return Ok(false);
        }
        if let Some(pending) = self.pending.as_ref() {
            let audio = app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>();
            let status = request(&audio, methods::PLAYER_TRANSITION_STATE, json!({}))?;
            if let Some(error) = status["error"].as_str() {
                let error = error.to_string();
                self.pending = None;
                return Err(error);
            }
            if status["token"].as_str() == Some(&pending.token) {
                let mut pending = self.pending.take().expect("pending transition");
                let mut event = pending.next.prepared.event(
                    app,
                    &pending.next.source,
                    status["state"]["duration"].as_f64(),
                )?;
                event.position = status["state"]["position"].as_f64().unwrap_or(0.0);
                pending.next.prepared.commit_transition(app, event).map_err(|error|error.to_string())?;
                pending.committed = true;
                audio.retire_file_channels(
                    pending.file_token.is_some(),
                    if options.1 { 4000 } else { 0 },
                )?;
                spawn_audio_worker_state_watcher(
                    app.clone(),
                    Some(pending.next.prepared.generation),
                );
                return Ok(true);
            }
            if status["pendingToken"].as_str() != Some(&pending.token) {
                self.pending = None;
                self.attempted = false;
            }
        }
        if let Some(receiver) = self.preparing.as_ref() {
            match receiver.try_recv() {
                Ok(Ok(Some(next))) => {
                    self.preparing = None;
                    next.prepared.check(app).map_err(|error|error.to_string())?;
                    if let Some(origin) = next.origin.as_ref() {
                        provider::check_origin(app, origin)?;
                    }
                    let audio = app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>();
                    let token = uuid::Uuid::new_v4().to_string();
                    let mut pending = Pending {
                        app: app.clone(),
                        next,
                        token: token.clone(),
                        file_token: None,
                        committed: false,
                    };
                    if !is_rust_playable_url(&pending.next.source) {
                        let descriptor =
                            audio.register_file_reader(files::open(app, &pending.next.source)?)?;
                        pending.file_token = Some(descriptor.token.clone());
                        pending.next.payload["file"] =
                            serde_json::to_value(descriptor).map_err(|error| error.to_string())?;
                    }
                    let payload = &mut pending.next.payload;
                    payload
                        .as_object_mut()
                        .ok_or("Invalid next source")?
                        .remove("position");
                    payload.as_object_mut().unwrap().remove("fade");
                    payload.as_object_mut().unwrap().remove("fadeDurationMs");
                    payload["token"] = json!(token);
                    payload["expectedSource"] = json!(snapshot.current_path);
                    payload["crossfade"] = json!(options.1);
                    payload["durationMs"] = json!(3000);
                    request(&audio, methods::PLAYER_PREPARE_TRANSITION, payload.clone())?;
                    self.pending = Some(pending);
                }
                Ok(Ok(None)) => self.preparing = None,
                Ok(Err(error)) => {
                    self.preparing = None;
                    return Err(error);
                }
                Err(TryRecvError::Disconnected) => self.preparing = None,
                Err(TryRecvError::Empty) => {}
            }
        }
        if !self.attempted
            && (options.0 || options.1)
            && snapshot.is_playing
            && snapshot
                .duration
                .is_some_and(|duration| duration > 0.0 && duration - snapshot.position <= 15.0)
        {
            self.attempted = true;
            let Some(prepared) = transport::Prepared::next_transition(app)? else {
                return Ok(false);
            };
            let (send, receiver) = mpsc::channel();
            self.preparing = Some(receiver);
            let app = app.clone();
            thread::spawn(move || {
                let result = (|| {
                    let deadline =
                        crate::plugin_host::requests::Deadline::after(Duration::from_secs(12));
                    let (payload, asset, origin) =
                        prepared.resolve(&app, deadline, &|| prepared.check(&app)).map_err(|error|error.to_string())?;
                    if asset.is_some() {
                        return Err(
                            "Automatic transition requires a resolved playback source".into()
                        );
                    }
                    let source = payload["source"]
                        .as_str()
                        .ok_or("Missing next source")?
                        .to_string();
                    Ok(Some(PreparedNext {
                        prepared,
                        payload,
                        source,
                        origin,
                    }))
                })();
                let _ = send.send(result);
            });
        }
        Ok(false)
    }
}
