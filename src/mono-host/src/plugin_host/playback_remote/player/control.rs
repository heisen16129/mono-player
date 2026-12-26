use super::{
    current_playback_generation, next_playback_generation, refresh_queue_index, PlayerState,
};
use super::queue::PlayerBackend;
use crate::context::HostContext as AppHandle;
use super::super::fault::{PlaybackFault,PlaybackResult};

fn session_position(backend: &PlayerBackend) -> Option<f64> {
    (backend.session_initialized && backend.current_source.is_some()
        && backend.current_source == backend.session_source)
        .then_some(backend.session_position)
}

pub fn unloaded_position(app: &AppHandle) -> Result<Option<f64>, String> {
    let state = app.state::<PlayerState>();
    let backend = state.inner.lock().map_err(|error| error.to_string())?;
    Ok(session_position(&backend))
}

pub fn generation(app: &AppHandle, stop: bool) -> Result<u64, String> {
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
) -> PlaybackResult<()> {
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
) -> PlaybackResult<bool> {
    if backend.playback_generation != generation {
        if deferred {
            return Err(PlaybackFault::counter("playback-generation",generation,backend.playback_generation));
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
