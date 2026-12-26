use super::*;
use std::sync::mpsc::{self, Receiver, TryRecvError};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Request {
    token: String,
    expected_source: String,
    source: String,
    file: Option<crate::plugin_host::storage_files::ReadDescriptor>,
    cache_identity: Option<OnlineAudioCacheIdentity>,
    crossfade: bool,
    duration_ms: u64,
}
struct Decoded {
    audio: Box<dyn Source<Item = f32> + Send>,
    duration: Option<Duration>,
    cache: Option<PathBuf>,
    stream: Option<Arc<(Mutex<StreamingHttpState>, Condvar)>>,
}
pub(super) struct Pending {
    request: Request,
    receiver: Option<Receiver<Result<Decoded, String>>>,
    decoded: Option<Decoded>,
    sink: Option<Arc<Sink>>,
    armed: Arc<AtomicBool>,
    started: Arc<AtomicBool>,
    cancelled: Arc<AtomicBool>,
}
impl Drop for Pending {
    fn drop(&mut self) {
        self.armed.store(false, Ordering::Release);
        if !self.started.load(Ordering::Acquire){self.cancelled.store(true,Ordering::Release);}
        if self.request.crossfade && !self.started.load(Ordering::Acquire) {
            if let Some(sink) = self.sink.take() {
                sink.stop();
            }
        }
    }
}

// The queued source starts at the audio queue boundary, not on a host timer.
struct BoundarySource {
    audio: Box<dyn Source<Item = f32> + Send>,
    armed: Arc<AtomicBool>,
    started: Arc<AtomicBool>,
}
impl Iterator for BoundarySource {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        if !self.started.load(Ordering::Acquire) && !self.armed.load(Ordering::Acquire) {
            return None;
        }
        let sample = self.audio.next()?;
        self.started.store(true, Ordering::Release);
        Some(sample)
    }
}
impl Source for BoundarySource {
    fn current_span_len(&self) -> Option<usize> {
        self.audio.current_span_len()
    }
    fn channels(&self) -> u16 {
        self.audio.channels()
    }
    fn sample_rate(&self) -> u32 {
        self.audio.sample_rate()
    }
    fn total_duration(&self) -> Option<Duration> {
        self.audio.total_duration()
    }
    fn try_seek(&mut self, pos: Duration) -> Result<(), SeekError> {
        self.audio.try_seek(pos)
    }
}

fn decode(request: &Request, cache_dir: PathBuf,cancelled:Arc<AtomicBool>) -> Result<Decoded, String> {
    if request.source.starts_with("http://") || request.source.starts_with("https://") {
        let result=staged::decode_online(request.source.clone(),cache_dir,request.cache_identity.clone(),Duration::ZERO,cancelled).map_err(|error|error.to_string())?;
        Ok(Decoded{audio:Box::new(result.decoder),duration:result.duration,cache:Some(result.cache),stream:Some(result.stream)})
    } else {
        let descriptor = request
            .file
            .as_ref()
            .ok_or("Local transition requires a file session")?;
        let descriptor =
            serde_json::from_value(serde_json::to_value(descriptor).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        let decoder = session_media::decode(descriptor)?;
        let duration = decoder.total_duration();
        Ok(Decoded {
            audio: Box::new(decoder),
            duration,
            cache: None,
            stream: None,
        })
    }
}
impl AudioBackend {
    pub(super) fn prepare_transition(
        &mut self,
        value: Value,
        cache_dir: &str,
    ) -> super::super::fault::PlaybackResult<()> {
        let request: Request =
            serde_json::from_value(value.clone()).map_err(|_| "Invalid transition")?;
        if uuid::Uuid::parse_str(&request.token).is_err(){
            return Err(crate::models::plugin_host::HostError::invalid("Invalid transition token").into());
        }
        if self.current_source.as_deref()!=Some(&request.expected_source)||self.sink.is_none(){
            return Err(super::super::fault::PlaybackFault::superseded("transition-source"));
        }
        self.cancel_transition(None);
        let (send, receiver) = mpsc::channel();
        let decode_request: Request =
            serde_json::from_value(value).map_err(|_| "Invalid transition")?;
        let cache = PathBuf::from(cache_dir);
        let cancelled=Arc::new(AtomicBool::new(false));let cancel=cancelled.clone();
        thread::spawn(move || {
            let _ = send.send(decode(&decode_request, cache,cancel));
        });
        self.pending_transition = Some(Pending {
            request,
            receiver: Some(receiver),
            decoded: None,
            sink: None,
            armed: Arc::new(AtomicBool::new(true)),
            started: Arc::new(AtomicBool::new(false)),
            cancelled,
        });
        self.transition_error = None;
        Ok(())
    }
    pub(super) fn cancel_transition(&mut self, token: Option<&str>) {
        if token.is_none()
            || self
                .pending_transition
                .as_ref()
                .is_some_and(|pending| Some(pending.request.token.as_str()) == token)
        {
            self.pending_transition = None;
        }
    }
    pub(super) fn poll_transition(&mut self) {
        let Some(mut pending) = self.pending_transition.take() else {
            return;
        };
        if let Some(receiver) = pending.receiver.as_ref() {
            match receiver.try_recv() {
                Ok(Ok(mut decoded)) => {
                    pending.receiver = None;
                    let audio = std::mem::replace(
                        &mut decoded.audio,
                        Box::new(rodio::source::Empty::new()),
                    );
                    let audio = AudioFrameSource::new(
                        audio,
                        Arc::clone(&self.audio_frame),
                    ).with_track_mix(Arc::clone(&self.track_mix), pending.request.source.clone());
                    let audio = BoundarySource {
                        audio: Box::new(audio),
                        armed: pending.armed.clone(),
                        started: pending.started.clone(),
                    };
                    if pending.request.crossfade {
                        match self.ensure_output_stream() {
                            Ok(stream) => {
                                let sink = Arc::new(Sink::connect_new(stream.mixer()));
                                sink.pause();
                                sink.set_volume(0.0);
                                sink.set_speed(self.speed);
                                sink.append(audio);
                                pending.sink = Some(sink);
                            }
                            Err(error) => {
                                self.transition_error = Some(error);
                                return;
                            }
                        }
                    } else if let Some(sink) = self.sink.as_ref() {
                        sink.append(audio);
                        pending.sink = Some(sink.clone());
                    }
                    pending.decoded = Some(decoded);
                }
                Ok(Err(error)) => {
                    self.transition_error = Some(error);
                    return;
                }
                Err(TryRecvError::Disconnected) => {
                    self.transition_error = Some("Next source preparation stopped".into());
                    return;
                }
                Err(TryRecvError::Empty) => {}
            }
        }
        if pending.request.crossfade && !pending.started.load(Ordering::Acquire) {
            if let (Some(previous), Some(next)) = (self.sink.as_ref(), pending.sink.as_ref()) {
                let remaining = self
                    .current_duration
                    .map(|duration| duration.saturating_sub(self.playback_position()));
                if !previous.is_paused()
                    && (previous.empty()
                        || remaining.is_some_and(|left| {
                            left <= Duration::from_millis(pending.request.duration_ms)
                        }))
                {
                    self.retire_current_stream();
                    pending.started.store(true, Ordering::Release);
                    next.set_speed(self.speed);
                    next.set_volume(0.0);
                    next.play();
                    self.fading_out = Some(previous.clone());
                    crossfade_sinks(
                        previous.clone(),
                        next.clone(),
                        self.volume,
                        Duration::from_millis(pending.request.duration_ms),
                        self.is_crossfading.clone(),
                    );
                }
            }
        }
        if pending.started.load(Ordering::Acquire) {
            if let Some(decoded) = pending.decoded.take() {
                self.current_source = Some(pending.request.source.clone());
                self.current_duration = decoded.duration;
                self.current_position_offset=Duration::ZERO;
                self.current_cache_path = decoded.cache;
                self.current_stream_state = decoded.stream;
                self.sink = pending.sink.take();
                self.last_error = None;
                self.completed_transition = Some(pending.request.token.clone());
                return;
            }
        }
        self.pending_transition = Some(pending);
    }
    pub(super) fn transition_state(&self) -> Value {
        json!({"token":self.completed_transition,"pendingToken":self.pending_transition.as_ref().map(|pending|&pending.request.token),"error":self.transition_error,"state":self.snapshot()})
    }
}
