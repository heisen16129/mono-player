use super::queue::*;

pub(super) fn restored_source(backend: &PlayerBackend) -> Result<(String, Option<usize>, f64), String> {
    let source = backend
        .current_source
        .as_deref()
        .ok_or_else(|| "No active audio to resume.".to_string())?;
    let track = stored_track_for_source(backend, source)
        .or_else(|| {
            backend
                .queue_index
                .and_then(|index| backend.queue_sources.get(index))
                .and_then(|source| stored_track_for_source(backend, source))
        })
        .ok_or_else(|| "No active audio to resume.".to_string())?;
    let position = if backend.session_source.as_deref() == Some(source) {
        backend.session_position.max(0.0)
    } else {
        0.0
    };
    // Resolve online identities again instead of reusing an expired playback URL.
    let source = track.inline().and_then(queue_track_plugin_source_key).unwrap_or_else(|| track.path().to_string());
    Ok((source, backend.queue_index, position))
}


