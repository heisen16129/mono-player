use super::{
    current_playback_generation, next_playback_generation, refresh_queue_index, PlayerState,
};
use super::queue::PlayerBackend;
use tauri::{AppHandle, Manager};

fn session_position(backend: &PlayerBackend) -> Option<f64> {
    (backend.session_initialized && backend.current_source.is_some()
        && backend.current_source == backend.session_source)
        .then_some(backend.session_position)
}

pub(crate) fn unloaded_position(app: &AppHandle) -> Result<Option<f64>, String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|error| error.to_string())?;
    Ok(session_position(&backend))
}

pub(crate) fn generation(app: &AppHandle, stop: bool) -> Result<u64, String> {
    let state = app.state::<PlayerState>();
    if stop {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        Ok(next_playback_generation(&mut backend))
    } else {
        current_playback_generation(&state.inner)
    }
}

pub(crate) fn commit(
    app: &AppHandle,
    generation: u64,
    position: Option<f64>,
    stop: bool,
    deferred: bool,
) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        if !update(&mut backend, generation, position, stop, deferred)? {
            return Ok(());
        }
    }
    if position.is_some() {
        super::session::save(app)?;
    }
    Ok(())
}

fn update(
    backend: &mut PlayerBackend,
    generation: u64,
    position: Option<f64>,
    stop: bool,
    deferred: bool,
) -> Result<bool, String> {
    if backend.playback_generation != generation {
        if deferred {
            return Err("Playback request was replaced.".into());
        }
        return Ok(false);
    }
    if deferred && session_position(backend).is_none() {
        return Err("No active track to seek.".into());
    }
    if stop {
        backend.current_source = None;
        refresh_queue_index(backend);
    }
    if let Some(position) = position {
        backend.session_position = position;
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugin_host::playback_remote::player::{queue::set_queue_backend, resume::restored_source};

    #[test]
    fn unloaded_seek_becomes_the_position_used_by_resume() {
        let mut backend = PlayerBackend::default();
        let source = "https://example.test/track.mp3";
        let track = serde_json::from_value(serde_json::json!({"id":1,"path":source,"title":"Track"})).unwrap();
        set_queue_backend(&mut backend, vec![track], Some(source), "repeat".into(), false, false, 3000);
        backend.current_source = Some(source.into());
        backend.session_initialized = true;
        backend.session_source = Some(source.into());
        backend.session_position = 26.0;
        let generation = backend.playback_generation;
        assert!(update(&mut backend, generation, Some(157.0), false, true).unwrap());
        assert_eq!(session_position(&backend), Some(157.0));
        assert_eq!(restored_source(&backend).unwrap().2, 157.0);
        assert!(update(&mut backend, generation.wrapping_add(1), Some(99.0), false, true).is_err());
        assert_eq!(session_position(&backend), Some(157.0));
    }

    #[test]
    fn unloaded_seek_without_current_track_does_not_create_a_session() {
        let mut backend = PlayerBackend::default();
        let generation = backend.playback_generation;
        assert!(update(&mut backend, generation, Some(25.0), false, true).is_err());
        assert_eq!(session_position(&backend), None);
    }
}


