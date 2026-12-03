use crate::models::plugin_host::ErrorCode;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::Request;
use crate::models::plugin_host::Result;
use crate::plugin_host::playback_remote::player::cache;
use crate::plugin_host::playback_remote::player::PlayerSnapshot;
use crate::plugin_host::playback_remote::player::PlayerState;
use crate::plugin_host::commands::HostState;
use crate::plugin_host::requests::authorized_all;
use crate::plugin_host::playback_remote::audio::AudioWorkerState;
use crate::workers::protocol::methods;
use crate::workers::protocol::WorkerMessage;
use crate::workers::protocol::WorkerRequest;
use serde_json::{json, Value};
use std::path::PathBuf;
use tauri::Manager;

fn unavailable() -> HostError {
    HostError::new(
        ErrorCode::ServiceUnavailable,
        "Playback cache is unavailable",
    )
}

fn validate(params: &Value) -> Result<()> {
    if params.as_object().map(|params| params.len()) != Some(0) {
        return Err(HostError::invalid(
            "Cache operations accept an empty object",
        ));
    }
    Ok(())
}

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    validate(&request.params)?;
    let clear = request.method == "playback.cache.clear";
    let permissions: &[&str] = if clear {
        &["playback.cache.read", "playback.cache.clear"]
    } else {
        &["playback.cache.read"]
    };
    let host = app.state::<HostState>();
    let state = app.state::<PlayerState>();
    let check = || authorized_all(&host.lifecycle, binding, permissions, || context.check());
    check()?;
    let root = state.cache_dir().map_err(|_| unavailable())?;
    let value = match request.method.as_str() {
        "playback.cache.default" => json!(state.default_cache_dir().to_string_lossy()),
        "playback.cache.temp" => json!(cache::system_temp_cache_dir().to_string_lossy()),
        "playback.cache.status" => {
            serde_json::to_value(cache::cache_status(&root, &[])).map_err(|_| unavailable())?
        }
        "playback.cache.clear" => {
            // Retain the audio pipe while inspecting and clearing. A new source
            // cannot replace the active cache file between inspection and unlink.
            let audio = app.state::<AudioWorkerState>();
            let mut worker = audio.lock_worker().map_err(|_| unavailable())?;
            check()?;
            let query = WorkerRequest {
                id: uuid::Uuid::new_v4().to_string(),
                method: methods::PLAYER_STATE.into(),
                payload: json!({}),
            };
            let snapshot = match worker.request(&query).map_err(|_| unavailable())? {
                WorkerMessage::Response {
                    ok: true,
                    payload: Some(payload),
                    ..
                } => {
                    serde_json::from_value::<PlayerSnapshot>(payload).map_err(|_| unavailable())?
                }
                _ => return Err(unavailable()),
            };
            let active: Vec<PathBuf> = [snapshot.active_cache_path, snapshot.current_path]
                .into_iter()
                .flatten()
                .map(PathBuf::from)
                .map(|path| crate::plugin_host::storage_files::local::canonicalize(&path).unwrap_or(path))
                .collect();
            let result = cache::clear_cache_files_checked(&root, &active, || {
                if !state.cache_dir_is_current(&root) {
                    return Err(HostError::new(
                        ErrorCode::Conflict,
                        "Cache directory changed",
                    ));
                }
                // This grants one deletion. Filesystem work is outside the
                // lifecycle lock; revocation prevents granting further files.
                check()
            })?;
            drop(worker);
            serde_json::to_value(result).map_err(|_| unavailable())?
        }
        _ => return Err(HostError::invalid("Unknown cache operation")),
    };
    check()?;
    Ok(value)
}


