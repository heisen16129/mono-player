use crate::{
    workers::{
        protocol::{decode_request, encode_line, methods, WorkerMessage, WorkerRequest},
    },
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{self, BufRead, Write},
    path::PathBuf,
};

mod process;
mod control;
pub(crate) use control::ScanWorkerState;

pub(crate) fn run() -> Result<(), String> {
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    let started_at_ms = crate::workers::worker_started_at_ms();

    for line in stdin.lock().lines() {
        let line = line.map_err(|err| err.to_string())?;
        if line.trim().is_empty() {
            continue;
        }

        let response = match decode_request(&line) {
            Ok(request) => handle_request(&mut stdout, request, started_at_ms)?,
            Err(error) => WorkerMessage::Response {
                id: "invalid-request".to_string(),
                ok: false,
                payload: None,
                error: Some(error),
            },
        };
        let should_shutdown = matches!(
            &response,
            WorkerMessage::Response {
                ok: true,
                payload: Some(payload),
                ..
            } if payload.get("shutdown").and_then(Value::as_bool) == Some(true)
        );

        write_message(&mut stdout, &response)?;

        if should_shutdown {
            break;
        }
    }

    Ok(())
}

fn handle_request<W: Write>(
    stdout: &mut W,
    request: WorkerRequest,
    started_at_ms: u128,
) -> Result<WorkerMessage, String> {
    match request.method.as_str() {
        methods::WORKER_PING => Ok(WorkerMessage::Response {
            id: request.id,
            ok: true,
            payload: Some(json!({ "pong": true, "worker": "scan" })),
            error: None,
        }),
        methods::WORKER_SHUTDOWN => Ok(WorkerMessage::Response {
            id: request.id,
            ok: true,
            payload: Some(json!({ "shutdown": true })),
            error: None,
        }),
        methods::WORKER_HEALTH => Ok(WorkerMessage::Response {
            id: request.id,
            ok: true,
            payload: Some(crate::workers::worker_health_payload("scan", started_at_ms)),
            error: None,
        }),
        methods::SCAN_MUSIC_DIR => {
            let payload = serde_json::from_value::<ScanMusicDirPayload>(request.payload)
                .map_err(|err| err.to_string())?;
            Ok(scan_music_dir(stdout, request.id, payload))
        }
        method => Ok(WorkerMessage::Response {
            id: request.id,
            ok: false,
            payload: None,
            error: Some(format!("unsupported scan worker method: {method}")),
        }),
    }
}

#[derive(Deserialize)]
struct ScanMusicDirPayload {
    path: String,
}

fn scan_music_dir<W: Write>(
    stdout: &mut W,
    request_id: String,
    payload: ScanMusicDirPayload,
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

    let result = crate::scanner::scan_music_dir_entries(&root, |track| {
        write_message(
            stdout,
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
            payload: Some(json!({ "tracks": count })),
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

fn write_message<W: Write>(stdout: &mut W, message: &WorkerMessage) -> Result<(), String> {
    let encoded = encode_line(message)?;
    stdout
        .write_all(encoded.as_bytes())
        .and_then(|_| stdout.flush())
        .map_err(|err| err.to_string())
}


