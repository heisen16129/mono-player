use crate::workers::protocol::{decode_request, encode_line, WorkerMessage};
use serde_json::Value;
use std::io::{self, BufRead, Write};

pub(crate) fn run(cache_dir: String) -> Result<(), String> {
    let mut runtime = crate::plugin_host::playback_remote::audio::AudioWorkerRuntime::new(cache_dir);
    let stdin = io::stdin();
    let mut stdout = io::stdout();

    for line in stdin.lock().lines() {
        let line = line.map_err(|err| err.to_string())?;
        if line.trim().is_empty() {
            continue;
        }

        let response = match decode_request(&line) {
            Ok(request) => crate::plugin_host::playback_remote::audio::handle_request(&mut runtime, request),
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

        let encoded = encode_line(&response)?;
        stdout
            .write_all(encoded.as_bytes())
            .map_err(|err| err.to_string())?;
        stdout.flush().map_err(|err| err.to_string())?;

        if should_shutdown {
            break;
        }
    }

    Ok(())
}

