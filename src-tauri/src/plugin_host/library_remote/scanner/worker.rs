use serde::Deserialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use crate::workers::protocol::{methods, WorkerMessage};

pub(crate) fn execute(request_id: String, params: Value, emit: impl FnMut(&WorkerMessage) -> Result<(), String>) -> Result<WorkerMessage, String> {
    let payload = serde_json::from_value::<ScanMusicDirPayload>(params).map_err(|error| error.to_string())?;
    Ok(scan_music_dir(request_id, payload, emit))
}

#[derive(Deserialize)]
struct ScanMusicDirPayload {
    path: String,
    cache_root: PathBuf,
}

fn scan_music_dir(
    request_id: String,
    payload: ScanMusicDirPayload,
    mut emit: impl FnMut(&WorkerMessage) -> Result<(), String>,
) -> WorkerMessage {
    let root = PathBuf::from(payload.path);
    if !crate::plugin_host::storage_files::local::is_dir(&root) {
        return WorkerMessage::Response {
            id: request_id,
            ok: false,
            payload: None,
            error: Some("Music directory does not exist or is not a folder.".to_string()),
        };
    }

    let result = crate::plugin_host::library_remote::scanner::scan_music_dir_entries(&root, &payload.cache_root, |track| {
        emit(
            &WorkerMessage::Event {
                name: methods::SCAN_TRACK.to_string(),
                payload: json!(track),
            },
        )
    });

    match result {
        Ok(count) => WorkerMessage::Response {
            id: request_id,
            ok: true,
            payload: Some(json!({"tracks": count})),
            error: None,
        },
        Err(error) => WorkerMessage::Response {
            id: request_id,
            ok: false,
            payload: None,
            error: Some(error),
        },
    }
}

