use crate::models::plugin_host::ErrorCode;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::Request;
use crate::models::plugin_host::Result;
use super::files as cache;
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
    let set_directory=request.method=="cache.setDirectory";
    if set_directory {
        if request.params.as_object().map(|params|params.len())!=Some(1)||!request.params.get("path").is_some_and(|path|path.is_null()||path.is_string()){
            return Err(HostError::invalid("Invalid cache directory"));
        }
    }else{validate(&request.params)?;}
    let clear = request.method == "cache.clear";
    let permissions: &[&str] = if clear {
        super::CLEAR_PERMISSIONS
    } else if set_directory {
        super::LOCATION_PERMISSIONS
    } else {
        &["playback.cache.read"]
    };
    let host = app.state::<HostState>();
    let state = app.state::<PlayerState>();
    let check = || authorized_all(&host.lifecycle, binding, permissions, || context.check());
    check()?;
    let root = state.cache_dir();
    let directory_snapshot=||->Result<Value>{
        let default=crate::paths::default_cache(app.path()).map_err(|_|unavailable())?;
        let configured=crate::paths::configured_cache(app.path()).map_err(|_|unavailable())?;
        let same=|path:&std::path::Path|crate::plugin_host::storage_files::local::canonicalize(path).unwrap_or_else(|_|path.to_owned());
        Ok(json!({"path":root,"defaultPath":default,"configuredPath":configured,"systemTempPath":cache::system_temp_cache_dir(),"restartRequired":same(&root)!=same(&configured)}))
    };
    let value = match request.method.as_str() {
        "cache.directory" => directory_snapshot()?,
        "cache.setDirectory"=>{
            check()?;
            crate::paths::save_cache_directory(app.path(),request.params["path"].as_str())
                .map_err(HostError::invalid)?;
            directory_snapshot()?
        },
        "cache.status" => {
            serde_json::to_value(cache::cache_status(&root, &[])).map_err(|_| unavailable())?
        }
        "cache.clear" => {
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


