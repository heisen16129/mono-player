use super::*;
use crate::models::plugin_host::time::MediaSeconds;

#[derive(Deserialize)]
#[serde(tag = "method", content = "params", deny_unknown_fields)]
pub(crate) enum Operation {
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
    #[serde(rename = "playback.next")]
    Next {},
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

pub(crate) struct Prepared {
    queue: Arc<Mutex<PlayerBackend>>,
    pub(crate) source: String,
    pub(crate) index: Option<usize>,
    pub(crate) position: f64,
    pub(crate) generation: u64,
    revision: u64,
    online: bool,
    preferred_quality: Option<String>,
}

pub(crate) fn select(app: &AppHandle, operation: Operation) -> Result<Prepared, String> {
    let state = app.state::<PlayerState>();
    let mut live = state.inner.lock().map_err(|error| error.to_string())?;
    select_in(&mut live, operation)
}

fn select_in(live: &mut PlayerBackend, operation: Operation) -> Result<Prepared, String> {
    let mut queue = live.clone();
    let keep_direct_track = matches!(&operation, Operation::Play { .. } | Operation::Resume {} | Operation::Quality { .. });
    let mut preferred_quality = None;
    let (source, index, position) = match operation {
        Operation::Start {
            tracks,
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
            select_queue_playback(&queue, requested_source.as_deref(), start_position)?
        }
        Operation::Next {} => {
            let (source, index) =
                next_queue_source_from_backend(&mut queue).ok_or("No next queue source.")?;
            (source, Some(index), 0.0)
        }
        Operation::Index { index } => {
            let source = queue.queue_sources.get(index).cloned().ok_or("Queue position was not found.")?;
            (source, Some(index), 0.0)
        }
        Operation::Play { track } => {
            let track = normalize_queue_track(track).ok_or("No playable queue source.")?;
            let source = queue_track_source_key(&track);
            queue.direct_track = Some(track);
            (source, None, 0.0)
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
                return Err("Playback quality is required.".into());
            }
            let current = current_plugin_queue_source_for_backend(&queue);
            if queue.current_source.is_some() && current.is_none() {
                return Err("Playback request was replaced.".into());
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
                return Err("Playback request was replaced.".into());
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
    if !keep_direct_track {
        queue.direct_track = None;
    }
    queue.current_source = Some(source.clone());
    queue.queue_index = index;
    Ok(Prepared {
        revision: live.queue_revision,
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
    pub(super) fn selected(app:&AppHandle,source:String,index:Option<usize>,position:f64,generation:Option<u64>,preferred_quality:Option<String>)->Result<Self,String>{
        let state=app.state::<PlayerState>();let live=state.inner.lock().map_err(|error|error.to_string())?;
        if generation.is_some_and(|value|value!=live.playback_generation){return Err("Playback request was replaced.".into());}
        let mut queue=live.clone();queue.current_source=Some(source.clone());queue.queue_index=index;
        Ok(Self{queue:Arc::new(Mutex::new(queue)),online:is_plugin_queue_source(&source)||is_rust_playable_url(&source),source,index,position,generation:live.playback_generation,revision:live.queue_revision,preferred_quality})
    }

    pub(super) fn next_transition(app:&AppHandle)->Result<Option<Self>,String>{
        let state=app.state::<PlayerState>();
        let live=state.inner.lock().map_err(|error|error.to_string())?;
        let mut queue=live.clone();
        let Some((source,index))=next_queue_source_from_backend(&mut queue)else{return Ok(None);};
        queue.current_source=Some(source.clone());queue.queue_index=Some(index);
        Ok(Some(Self{queue:Arc::new(Mutex::new(queue)),source:source.clone(),index:Some(index),position:0.0,generation:live.playback_generation,revision:live.queue_revision,online:is_plugin_queue_source(&source)||is_rust_playable_url(&source),preferred_quality:None}))
    }
    fn check_in(&self, live: &PlayerBackend) -> Result<(), String> {
        if live.playback_generation != self.generation || live.queue_revision != self.revision {
            return Err("Playback request was replaced.".into());
        }
        Ok(())
    }
    pub(crate) fn check(&self, app: &AppHandle) -> Result<(), String> {
        let state = app.state::<PlayerState>();
        let live = state.inner.lock().map_err(|error| error.to_string())?;
        self.check_in(&live)
    }
    pub(crate) fn resolve(
        &self,
        app: &AppHandle,
        deadline:crate::plugin_host::requests::Deadline,
        check: &dyn Fn() -> Result<(), String>,
    ) -> Result<(Value,Option<crate::plugin_host::remote::media_cache::Asset>,Option<crate::models::plugin_host::music_provider::SourceIdentity>), String> {
        let resolved = resolve_queue_source_authorized(
            &self.queue,
            app,
            self.source.clone(),
            self.index,
            Some(self.generation),
            self.preferred_quality.clone(),
            deadline,
            true,
            check,
        )?;
        check()?;
        if !is_rust_playable_url(&resolved.source) && !crate::plugin_host::storage_files::local::is_file(&resolved.source) {
            return Err("Audio file does not exist.".into());
        }
        let behavior=crate::plugin_host::playback_remote::behavior::read(app).map_err(|error|error.message)?;
        let crossfade=behavior["crossfadePlayback"].as_bool().unwrap_or(false);
        let fade=crossfade || behavior["fadePlayback"].as_bool().unwrap_or(false);
        Ok((json!({"source":resolved.source,"position":self.position,"cacheIdentity":resolved.cache_identity,"fade":fade,"fadeDurationMs":if crossfade {3000} else {700}}),resolved.provider_asset,resolved.provider_origin))
    }
    pub(crate) fn event(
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
    pub(crate) fn commit_failed(&self, app: &AppHandle) -> Result<(), String> {
        let mut event = self.event(app, &self.source, None)?;
        event.position = 0.0;
        self.commit(app, event)?;
        super::session::save_logged(app);
        Ok(())
    }
    pub(crate) fn advance_after_failure(&mut self, app: &AppHandle) -> Result<bool, String> {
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
    pub(crate) fn track_count(&self) -> usize {
        self.queue
            .lock()
            .map(|queue| queue.queue_tracks.len())
            .unwrap_or(0)
    }
    pub(crate) fn commit(&self,app:&AppHandle,event:PlaybackAdvancedEvent)->Result<QueueSnapshot,String>{
        let snapshot=self.commit_transition(app,event)?;
        spawn_audio_worker_state_watcher(app.clone(),Some(self.generation));
        Ok(snapshot)
    }
    pub(super) fn commit_transition(
        &self,
        app: &AppHandle,
        event: PlaybackAdvancedEvent,
    ) -> Result<QueueSnapshot, String> {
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

pub(crate) fn check_generation(app: &AppHandle, generation: u64) -> Result<(), String> {
    ensure_current_playback_generation(&app.state::<PlayerState>().inner, Some(generation))
}
pub(crate) fn resumed(app: &AppHandle, generation: u64) {
    spawn_audio_worker_state_watcher(app.clone(), Some(generation));
}



fn queue_contents_changed(before: &PlayerBackend, after: &PlayerBackend) -> Result<bool, String> {
    Ok(before.queue_sources != after.queue_sources
        || queue_playback_options(before).0 != queue_playback_options(after).0
        || serde_json::to_value(&before.queue_tracks).map_err(|error| error.to_string())?
            != serde_json::to_value(&after.queue_tracks).map_err(|error| error.to_string())?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn direct_play_preserves_an_existing_queue() {
        let mut backend = PlayerBackend::default();
        let queued_path = r"D:\music\queued.flac";
        let queued_track = serde_json::from_value(json!({"id":2,"path":queued_path,"title":"Queued"})).unwrap();
        set_queue_backend(&mut backend, vec![queued_track], None, "repeat".into(), false, false, 3000);
        let path = r"D:\music\song.flac";
        let track = serde_json::from_value(json!({"id":1,"path":path,"title":"Song"})).unwrap();
        let prepared = select_in(&mut backend, Operation::Play { track }).unwrap();
        assert_eq!(prepared.source, path);
        assert_eq!(prepared.index, None);
        let selected = prepared.queue.lock().unwrap();
        assert_eq!(selected.queue_sources, [queued_path]);
        assert_eq!(selected.queue_tracks[0].id, 2);
        assert_eq!(selected.direct_track.as_ref().unwrap().path, path);
    }

    #[test]
    fn replacement_queue_and_playback_selection_are_separate() {
        let mut queue = PlayerBackend::default();
        let first = "https://example.test/a.mp3";
        let second = "https://example.test/b.mp3";
        let tracks = vec![
            serde_json::from_value(json!({"id":1,"path":first,"title":"A"})).unwrap(),
            serde_json::from_value(json!({"id":2,"path":second,"title":"B"})).unwrap(),
        ];
        set_queue_backend(&mut queue, tracks, None, "repeat".into(), false, false, 3000);
        assert!(queue.current_source.is_none());
        assert_eq!(queue.queue_sources, [first, second]);

        let position = serde_json::from_value(json!(5.0)).unwrap();
        assert_eq!(select_queue_playback(&queue, Some(second), position).unwrap(),
            (second.into(), Some(1), 5.0));
        assert!(queue.current_source.is_none());
        assert_eq!(queue.queue_sources, [first, second]);
    }
    #[test]
    fn switching_track_does_not_change_queue_contents() {
        let mut before = PlayerBackend::default();
        before.queue_sources = vec!["A".into(), "B".into()];
        before.current_source = Some("A".into());
        let mut after = before.clone();
        after.current_source = Some("B".into()); after.queue_index = Some(1); after.session_position = 5.0;
        assert!(!queue_contents_changed(&before, &after).unwrap());
        after.queue_sources.reverse();
        assert!(queue_contents_changed(&before, &after).unwrap());
    }
    #[test]
    fn replacing_queue_track_data_is_a_list_change() {
        let mut before = PlayerBackend::default();
        before.queue_tracks.push(serde_json::from_value(json!({"id":1,"path":"A","title":"A","artwork":"thumb"})).unwrap());
        let mut after = before.clone(); after.queue_tracks[0].artwork = Some("new-cover".into());
        assert!(queue_contents_changed(&before, &after).unwrap());
    }
}
