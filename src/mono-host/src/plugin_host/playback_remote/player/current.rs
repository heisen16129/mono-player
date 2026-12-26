use super::*;
use super::super::fault::PlaybackResult;

pub(crate) fn read(app: &AppHandle) -> PlaybackResult<Option<PlaybackAdvancedEvent>> {
    read_with_audio(app).map(|(current, _, _)| current)
}

fn read_with_audio(app: &AppHandle) -> PlaybackResult<(Option<PlaybackAdvancedEvent>, PlayerSnapshot, String)> {
    let state = app.state::<PlayerState>();
    let (source, index, generation, position, mode) = {
        let backend = state.inner.lock().map_err(|error| error.to_string())?;
        (backend.current_source.clone(), backend.queue_index, backend.playback_generation, backend.session_position, queue_playback_options(&backend).0)
    };
    let audio = player_snapshot(app)?;
    super::transport::check_generation(app,generation)?;
    let Some(source) = source else { return Ok((None, audio, mode)); };
    let loaded = audio.current_path.as_deref() == Some(source.as_str());
    let position = if loaded {
        audio.position
    } else {
        position
    };
    let online = is_plugin_queue_source(&source) || is_rust_playable_url(&source);
    let duration = if loaded { audio.duration } else { None };
    let track = playback_advanced_track(&state.inner, app, &source, index, online, duration)?;
    super::transport::check_generation(app,generation)?;
    Ok((Some(PlaybackAdvancedEvent { source, track, position }), audio, mode))
}

pub(crate) fn bar(app: &AppHandle) -> PlaybackResult<Value> {
    let (current, mut audio, mode) = read_with_audio(app)?;
    audio.audio_frame = None;
    let loaded = current.as_ref().is_some_and(|track| Some(track.source.as_str()) == audio.current_path.as_deref());
    let state = if loaded && audio.is_buffering {
        "buffering"
    } else if loaded && audio.is_playing {
        "playing"
    } else if loaded {
        "paused"
    } else if current.is_some() {
        "ready"
    } else {
        "idle"
    };
    let mut snapshot = json!({ "current": current, "audio": audio, "state": state, "playbackMode": mode });
    if let Some(track) = current.as_ref() {
        let player = app.state::<PlayerState>();
        let selected = player.selected_lyrics.lock().map_err(|error| error.to_string())?;
        if let Some(lyrics) = selected.as_ref().filter(|lyrics| {
            lyrics["source"].as_str().is_some_and(|source| {
                source == track.source || track.track.as_ref().is_some_and(|item| source == queue_track_source_key(item))
            })
        }) {
            snapshot["selectedLyrics"] = lyrics.clone();
        }
    }
    Ok(snapshot)
}
