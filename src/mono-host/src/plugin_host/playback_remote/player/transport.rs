use super::*;
use super::super::fault::{PlaybackFault,PlaybackResult};
use super::queue_source::{CollectionGuard, QueueOrigin};
use crate::models::plugin_host::time::MediaSeconds;

#[derive(Deserialize)]
#[serde(tag = "method", content = "params", deny_unknown_fields)]
pub enum Operation {
    #[serde(rename = "playback.start")]
    Start {
        tracks: Vec<QueueTrack>,
        #[serde(rename = "requestedSource")]
        requested_source: Option<String>,
        #[serde(rename = "playbackMode")]
        playback_mode: String,
        #[serde(rename = "seamlessPlayback")]
        seamless_playback: bool,
        #[serde(rename = "crossfadePlayback")]
        crossfade_playback: bool,
        #[serde(rename = "crossfadeDurationMs")]
        crossfade_duration_ms: u64,
        #[serde(rename = "startPosition")]
        start_position: MediaSeconds,
    },
    #[serde(rename = "playback.restartCollection")]
    RestartCollection {},
    #[serde(rename = "playback.next")]
    Next {},
    #[serde(rename = "playback.next.random")]
    RandomNext {},
    #[serde(rename = "playback.previous")]
    Previous {},
    #[serde(rename = "playback.index")]
    Index { index: usize },
    #[serde(rename = "playback.play")]
    Play { track: QueueTrack },
    #[serde(rename = "playback.resume")]
    Resume {},
    #[serde(rename = "playback.quality")]
    Quality {
        quality: String,
        #[serde(rename = "startPosition")]
        start_position: MediaSeconds,
        #[serde(rename = "providerId")]
        provider_id: Option<String>,
        #[serde(rename = "sourceId")]
        source_id: Option<String>,
        track: Option<QueueTrack>,
    },
}

pub struct Prepared {
    queue: Arc<Mutex<PlayerBackend>>,
    pub source: String,
    pub index: Option<usize>,
    pub position: f64,
    pub generation: u64,
    revision: u64,
    collection_request: Option<u64>,
    online: bool,
    preferred_quality: Option<String>,
}

pub(super) fn validate_snapshot(live:&PlayerBackend,generation:Option<u64>,revision:Option<u64>,collection:Option<u64>)->PlaybackResult<()>{
    for (cause,expected,current) in [
        ("playback-generation",generation,live.playback_generation),
        ("queue-revision",revision,live.queue_revision),
        ("collection-request",collection,live.collection_request),
    ]{
        if let Some(expected)=expected.filter(|expected|*expected!=current){
            return Err(PlaybackFault::counter(cause,expected,current));
        }
    }
    Ok(())
}

pub(crate) fn select_for_collection(
    app: &AppHandle,
    mut operation: Operation,
    guard: Option<CollectionGuard>,
    origin: Option<QueueOrigin>,
) -> PlaybackResult<Prepared> {
    let tracks = match &mut operation {
        Operation::Start { tracks, .. } => queue_library::store_tracks(app, std::mem::take(tracks).into_iter().filter_map(normalize_queue_track).collect())?,
        _ => Vec::new(),
    };
    let state = app.state::<PlayerState>();
    let mut live = state.inner.lock().map_err(|error| error.to_string())?;
    if let Some(guard)=guard{
        validate_snapshot(&live,guard.version.map(|version|version.0),guard.version.map(|version|version.1),Some(guard.request))?;
    }
    let mut prepared = select_in(&mut live, operation, tracks, origin)?;
    prepared.collection_request = guard.map(|guard| guard.request);
    Ok(prepared)
}

fn select_in(live: &mut PlayerBackend, operation: Operation, tracks: Vec<StoredQueueTrack>, origin: Option<QueueOrigin>) -> PlaybackResult<Prepared> {
    let mut queue = live.clone();
    let keep_direct_track = matches!(&operation, Operation::Play { .. } | Operation::Resume {} | Operation::Quality { .. });
    let mut preferred_quality = None;
    let (source, index, position) = match operation {
        Operation::Start {
            tracks: _,
            requested_source,
            playback_mode,
            seamless_playback,
            crossfade_playback,
            crossfade_duration_ms,
            start_position,
        } => {
            set_queue_backend(
                &mut queue,
                tracks,
                None,
                playback_mode,
                seamless_playback,
                crossfade_playback,
                crossfade_duration_ms,
            );
            queue.queue_source = origin;
            select_queue_playback(&queue, requested_source.as_deref(), start_position)?
        }
        Operation::RestartCollection {} => {
            let (source, index) = initial_queue_source(&queue, None).ok_or("No playable queue source.")?;
            (source, Some(index), 0.0)
        }
        Operation::Next {} => {
            let (source, index) =
                next_queue_source_from_backend(&mut queue).ok_or("No next queue source.")?;
            (source, Some(index), 0.0)
        }
        Operation::RandomNext {} => {
            let (source, index) = random_next_queue_source(&queue).ok_or("No next queue source.")?;
            (source, Some(index), 0.0)
        }
        Operation::Index { index } => {
            let source = queue.queue_sources.get(index).cloned().ok_or("Queue position was not found.")?;
            (source, Some(index), 0.0)
        }
        Operation::Play { track } => {
            let track = normalize_queue_track(track).ok_or("No playable queue source.")?;
            let source = queue_track_source_key(&track);
            let index = queue_order_index_for_source(&queue, &source);
            queue.direct_track = Some(track);
            (source, index, 0.0)
        }
        Operation::Previous {} => {
            let private = Arc::new(Mutex::new(queue));
            let (source, index) =
                previous_queue_source(&private)?.ok_or("No previous queue source.")?;
            queue = private.lock().map_err(|error| error.to_string())?.clone();
            (source, Some(index), 0.0)
        }
        Operation::Resume {} => resume::restored_source(&queue)?,
        Operation::Quality {
            quality,
            start_position,
            provider_id,
            source_id,
            track,
        } => {
            let quality = quality.trim().to_string();
            if quality.is_empty() {
                return Err(crate::models::plugin_host::HostError::invalid("Playback quality is required.").into());
            }
            let current = current_plugin_queue_source_for_backend(&queue);
            if queue.current_source.is_some() && current.is_none() {
                return Err(PlaybackFault::superseded("source-changed"));
            }
            let requested = provider_id
                .as_deref()
                .zip(source_id.as_deref())
                .map(|(provider, id)| format!("plugin://{}/{}", provider.trim(), id.trim()))
                .or_else(|| track.as_ref().and_then(queue_track_plugin_source_key));
            if current
                .as_ref()
                .zip(requested.as_ref())
                .is_some_and(|((source, _), requested)| source != requested)
            {
                return Err(PlaybackFault::superseded("source-changed"));
            }
            let explicit = provider_id
                .as_deref()
                .zip(source_id.as_deref())
                .and_then(|(provider, id)| plugin_queue_source_for_identity(&queue, provider, id));
            let inserted =
                track.and_then(|track| ensure_plugin_queue_track_for_backend(&mut queue, track));
            let (source, index) = current
                .or(explicit)
                .or(inserted)
                .ok_or("Current queue track is not an online track.")?;
            preferred_quality = Some(quality);
            (source, index, start_position.into())
        }
    };
    let generation = next_playback_generation(live);
    queue.playback_generation = generation;
    queue.playback_cancelled=live.playback_cancelled.clone();
    if !keep_direct_track {
        queue.direct_track = None;
    }
    queue.current_source = Some(source.clone());
    queue.queue_index = index;
    Ok(Prepared {
        revision: live.queue_revision,
        collection_request: None,
        queue: Arc::new(Mutex::new(queue)),
        online: is_plugin_queue_source(&source) || is_rust_playable_url(&source),
        source,
        index,
        position,
        generation,
        preferred_quality,
    })
}

fn select_queue_playback(
    queue: &PlayerBackend,
    requested_source: Option<&str>,
    start_position: MediaSeconds,
) -> Result<(String, Option<usize>, f64), String> {
    let (source, index) = initial_queue_source(queue, requested_source)
        .ok_or("No playable queue source.")?;
    Ok((source, Some(index), start_position.into()))
}

impl Prepared {
    pub fn committed_version(&self) -> (u64, u64) {
        (self.generation, self.revision.wrapping_add(1))
    }
    pub(super) fn selected(app:&AppHandle,source:String,index:Option<usize>,position:f64,generation:Option<u64>,preferred_quality:Option<String> )->PlaybackResult<Self>{
        let state=app.state::<PlayerState>();let live=state.inner.lock().map_err(|error|error.to_string())?;
        validate_snapshot(&live,generation,None,None)?;
        let mut queue=live.clone();queue.current_source=Some(source.clone());queue.queue_index=index;
        Ok(Self{queue:Arc::new(Mutex::new(queue)),online:is_plugin_queue_source(&source)||is_rust_playable_url(&source),source,index,position,generation:live.playback_generation,revision:live.queue_revision,collection_request:None,preferred_quality})
    }

    pub(super) fn next_transition(app:&AppHandle)->Result<Option<Self>,String>{
        let state=app.state::<PlayerState>();
        let live=state.inner.lock().map_err(|error|error.to_string())?;
        let mut queue=live.clone();
        let Some((source,index))=next_queue_source_from_backend(&mut queue)else{return Ok(None);};
        queue.current_source=Some(source.clone());queue.queue_index=Some(index);
        Ok(Some(Self{queue:Arc::new(Mutex::new(queue)),source:source.clone(),index:Some(index),position:0.0,generation:live.playback_generation,revision:live.queue_revision,collection_request:None,online:is_plugin_queue_source(&source)||is_rust_playable_url(&source),preferred_quality:None}))
    }
    fn check_in(&self, live: &PlayerBackend) -> PlaybackResult<()> {
        validate_snapshot(live,Some(self.generation),Some(self.revision),self.collection_request)
    }
    pub(crate) fn check(&self, app: &AppHandle) -> PlaybackResult<()> {
        let state = app.state::<PlayerState>();
        let live = state.inner.lock().map_err(|error| error.to_string())?;
        self.check_in(&live)
    }
    pub(crate) fn resolve(
        &self,
        app: &AppHandle,
        deadline:crate::plugin_host::requests::Deadline,
        check: &dyn Fn() -> PlaybackResult<()>,
    ) -> PlaybackResult<(Value,Option<crate::plugin_host::remote::media_cache::Asset>,Option<crate::models::plugin_host::music_provider::SourceIdentity>)> {
        check()?;
        // Preserve provider cancellation and recheck the live queue before
        // treating any decoder or provider error as a playback failure.
        let resolved = match resolve_queue_source_authorized(
            &self.queue,
            app,
            self.source.clone(),
            self.index,
            Some(self.generation),
            self.preferred_quality.clone(),
            deadline,
            true,
            check,
        ){
            Ok(resolved)=>resolved,
            Err(error)=>{check()?;return Err(error);}
        };
        check()?;
        if !is_rust_playable_url(&resolved.source) && !crate::plugin_host::storage_files::local::is_file(&resolved.source) {
            return Err("Audio file does not exist.".into());
        }
        let behavior=crate::plugin_host::playback_remote::behavior::read(app).map_err(|error|error.message)?;
        let crossfade=behavior["crossfadePlayback"].as_bool().unwrap_or(false);
        let fade=crossfade || behavior["fadePlayback"].as_bool().unwrap_or(false);
        Ok((json!({"source":resolved.source,"position":self.position,"cacheIdentity":resolved.cache_identity,"fade":fade,"fadeDurationMs":if crossfade {3000} else {700}}),resolved.provider_asset,resolved.provider_origin))
    }
    pub fn event(
        &self,
        app: &AppHandle,
        source: &str,
        duration: Option<f64>,
    ) -> Result<PlaybackAdvancedEvent, String> {
        let track =
            playback_advanced_track(&self.queue, app, source, self.index, self.online, duration)?;
        Ok(PlaybackAdvancedEvent {
            source: source.into(),
            track,
            position: self.position,
        })
    }
    pub(crate) fn commit_failed(&self, app: &AppHandle) -> PlaybackResult<()> {
        let mut event = self.event(app, &self.source, None)?;
        event.position = 0.0;
        self.commit(app, event)?;
        super::session::save_logged(app);
        Ok(())
    }
    pub fn advance_after_failure(&mut self, app: &AppHandle) -> Result<bool, String> {
        if read_playback_failure_action(app) != "next" {
            return Ok(false);
        }
        let Some((source, index)) = next_queue_source_after_failure(&self.queue)? else {
            return Ok(false);
        };
        self.online = is_plugin_queue_source(&source) || is_rust_playable_url(&source);
        self.source = source.clone();
        self.index = Some(index);
        self.position = 0.0;
        self.preferred_quality = None;
        let mut queue = self.queue.lock().map_err(|error| error.to_string())?;
        queue.direct_track = None;
        queue.current_source = Some(source);
        queue.queue_index = Some(index);
        Ok(true)
    }
    pub fn track_count(&self) -> usize {
        self.queue
            .lock()
            .map(|queue| queue.queue_tracks.len())
            .unwrap_or(0)
    }
    pub(crate) fn commit(&self,app:&AppHandle,event:PlaybackAdvancedEvent)->PlaybackResult<QueueSnapshot>{
        let snapshot=self.commit_transition(app,event)?;
        spawn_audio_worker_state_watcher(app.clone(),Some(self.generation));
        Ok(snapshot)
    }
    pub(super) fn commit_transition(
        &self,
        app: &AppHandle,
        event: PlaybackAdvancedEvent,
    ) -> PlaybackResult<QueueSnapshot> {
        let state = app.state::<PlayerState>();
        let (snapshot, queue_changed) = {
            let mut live = state.inner.lock().map_err(|error| error.to_string())?;
            self.check_in(&live)?;
            let mut queue = self
                .queue
                .lock()
                .map_err(|error| error.to_string())?
                .clone();
            let queue_changed = queue_contents_changed(&live, &queue)?;
            queue.current_source = Some(event.source.clone());
            replace_queue_backend(&mut live, queue);
            live.session_source = Some(event.source.clone());
            live.session_position = event.position;
            live.session_initialized = true;
            (queue_snapshot_from_backend(&live), queue_changed)
        };
        publish_playback_advanced(app, &event);
        if queue_changed { let _ = crate::plugin_host::service_events::emit(&app,"queue", &snapshot); }
        Ok(snapshot)
    }
}

pub(crate) fn check_generation(app: &AppHandle, generation: u64) -> PlaybackResult<()> {
    let state=app.state::<PlayerState>();
    let live=state.inner.lock().map_err(|error|error.to_string())?;
    validate_snapshot(&live,Some(generation),None,None)
}
pub fn resumed(app: &AppHandle, generation: u64) {
    spawn_audio_worker_state_watcher(app.clone(), Some(generation));
}



fn queue_contents_changed(before: &PlayerBackend, after: &PlayerBackend) -> Result<bool, String> {
    if before.queue_sources != after.queue_sources
        || before.queue_source != after.queue_source
        || queue_playback_options(before).0 != queue_playback_options(after).0
        || before.queue_tracks.len() != after.queue_tracks.len()
    {
        return Ok(true);
    }
    for (before, after) in before.queue_tracks.iter().zip(&after.queue_tracks) {
        let equal = match (before, after) {
            (StoredQueueTrack::Local { id: left, source: left_source }, StoredQueueTrack::Local { id: right, source: right_source }) =>
                left == right && left_source == right_source,
            (StoredQueueTrack::Inline(left), StoredQueueTrack::Inline(right)) =>
                serde_json::to_value(left).map_err(|error| error.to_string())?
                    == serde_json::to_value(right).map_err(|error| error.to_string())?,
            _ => false,
        };
        if !equal { return Ok(true); }
    }
    Ok(false)
}


#[cfg(test)]
mod cancellation_tests {
    use super::*;
    #[test]
    fn playback_generation_queue_revision_and_collection_request_are_distinct_cancellations(){
        let mut live=PlayerBackend::default();live.playback_generation=10;live.queue_revision=20;live.collection_request=30;
        assert!(validate_snapshot(&live,Some(10),Some(20),Some(30)).is_ok());
        for (generation,revision,collection,cause) in [
            (9,20,30,"playback-generation"),(10,19,30,"queue-revision"),(10,20,29,"collection-request")
        ]{
            let failure=validate_snapshot(&live,Some(generation),Some(revision),Some(collection)).unwrap_err().into_host();
            assert_eq!(failure.code,crate::models::plugin_host::ErrorCode::Cancelled);
            assert_eq!(failure.details.unwrap()["cause"],cause);
        }
    }
}
