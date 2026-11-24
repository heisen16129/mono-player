use super::*;
use crate::models::plugin_host::{HostError,ErrorCode,Result};
pub(crate) fn library_start_parameters(app:&AppHandle,track:Track)->Result<Value>{
    let state=app.state::<PlayerState>();
    let (mode,crossfade,duration)={let queue=state.inner.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Queue is unavailable"))?;queue_playback_options(&queue)};
    Ok(json!({"tracks":[model_track_to_queue_track(track)],"requestedSource":null,"playbackMode":mode,"seamlessPlayback":false,"crossfadePlayback":crossfade,"crossfadeDurationMs":duration,"startPosition":0}))
}
