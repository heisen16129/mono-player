use crate::workers::protocol::{decode_request, WorkerMessage};
use serde_json::Value;
use std::{io::{self, BufRead}, sync::{Arc, Mutex}};

pub(crate) fn run() -> Result<(), String> {
    let stdin = io::stdin();
    let stdout = Arc::new(Mutex::new(io::stdout()));
    let started_at_ms = crate::workers::worker_started_at_ms();
    let runtime = crate::plugin_host::downloads_remote::worker::Runtime::new(Arc::clone(&stdout));

    for line in stdin.lock().lines() {
        let line = line.map_err(|err| err.to_string())?;
        if line.trim().is_empty() {
            continue;
        }

        let response = match decode_request(&line) {
            Ok(request) => {
                let request_id = request.id.clone();
                match runtime.handle(request, started_at_ms) {
                    Ok(response) => response,
                    Err(error) => WorkerMessage::Response {
                        id: request_id,
                        ok: false,
                        payload: None,
                        error: Some(error),
                    },
                }
            }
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

        crate::workers::protocol::write_shared_message(&stdout, &response)?;

        if should_shutdown {
            break;
        }
    }

    Ok(())
}

