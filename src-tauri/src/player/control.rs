use super::{
    current_playback_generation, next_playback_generation, refresh_queue_index, PlayerState,
};
use tauri::{AppHandle, Manager};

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
) -> Result<(), String> {
    let state = app.state::<PlayerState>();
    {
        let mut backend = state.inner.lock().map_err(|error| error.to_string())?;
        if !update(&mut backend, generation, position, stop) {
            return Ok(());
        }
    }
    if position.is_some() {
        super::session::save(app)?;
    }
    Ok(())
}

fn update(
    backend: &mut super::queue::PlayerBackend,
    generation: u64,
    position: Option<f64>,
    stop: bool,
) -> bool {
    if backend.playback_generation != generation {
        return false;
    }
    if stop {
        backend.current_source = None;
        refresh_queue_index(backend);
    }
    if let Some(position) = position {
        backend.session_position = position;
    }
    true
}


