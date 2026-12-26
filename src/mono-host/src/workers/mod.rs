pub mod manager;
pub mod protocol;
pub mod audio;
pub mod audio_extension;
use serde_json::{json, Value};
use std::{
    process,
    time::{SystemTime, UNIX_EPOCH},
};

pub const SCAN_WORKER_FLAG: &str = "--mono-scan-worker";
pub const AUDIO_WORKER_FLAG: &str = "--mono-audio-worker";
pub const DOWNLOAD_WORKER_FLAG: &str = "--mono-download-worker";

pub fn worker_started_at_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

pub fn worker_health_payload(worker: &str, started_at_ms: u128) -> Value {
    json!({
        "worker": worker,
        "pid": process::id(),
        "startedAtMs": started_at_ms,
    })
}

pub mod download;
pub mod scanner;
use std::env;
pub fn run_worker_from_args() -> Result<bool, String> {
    let mut args = env::args().skip(1);
    match args.next().as_deref() {
        Some("--mono-host-js-worker") => {
            crate::plugin_host::host_js::process::run()?;
            Ok(true)
        }
        Some(AUDIO_WORKER_FLAG) => {
            let cache_dir = args.next().unwrap_or_default();
            crate::plugin_host::audio_effects_host::worker::assemble();
            crate::plugin_host::mono_audio_effects::assemble()?;
            audio::run(cache_dir)?;
            Ok(true)
        }
        Some(DOWNLOAD_WORKER_FLAG) => {
            download::run()?;
            Ok(true)
        }
        Some(SCAN_WORKER_FLAG) => {
            scanner::run()?;
            Ok(true)
        }
        _ => Ok(false),
    }
}
