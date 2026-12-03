use super::*;

pub(crate) fn read(app: &AppHandle) -> Result<Option<PlaybackAdvancedEvent>, String> {
    let state = app.state::<PlayerState>();
    let (source, index, generation, position) = {
        let backend = state.inner.lock().map_err(|error| error.to_string())?;
        (backend.current_source.clone(), backend.queue_index, backend.playback_generation, backend.session_position)
    };
    let Some(source) = source else { return Ok(None); };
    let audio = player_snapshot(app)?;
    let position = if audio.current_path.is_some() { audio.position } else { position };
    let online = is_plugin_queue_source(&source) || is_rust_playable_url(&source);
    let track = playback_advanced_track(&state.inner, app, &source, index, online, audio.duration)?;
    ensure_current_playback_generation(&state.inner, Some(generation))?;
    Ok(Some(PlaybackAdvancedEvent { source, track, position }))
}
