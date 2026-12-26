use super::{files, queue::PlayerBackend, PlayerState};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use crate::plugin_host::remote::native::CallContext;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{io::{Read, Seek, SeekFrom}, path::Path, sync::atomic::Ordering};
use crate::context::HostContext as AppHandle;

const MAX_AUDIO: u64 = 96 * 1024 * 1024;
const CHUNK: u64 = 128 * 1024;

fn select(backend: &PlayerBackend, matching_source: &str, expected: Option<u64>) -> Option<u64> {
    // There is deliberately no path to open in the request: matching_source
    // is only an equality guard against reading a song the caller did not ask for.
    let current = backend.current_source.as_deref()?;
    if current != matching_source || backend.session_source.as_deref() != Some(current)
        || !backend.session_initialized || !Path::new(current).is_absolute()
        || expected.is_some_and(|generation| backend.playback_generation != generation) { return None; }
    Some(backend.playback_generation)
}

pub fn read(app: &AppHandle, params: &Value, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    let hint = params["expectedSource"].as_str().ok_or_else(|| HostError::invalid("Missing track guard"))?;
    let generation = params["generation"].as_u64();
    let offset = params["offset"].as_u64().ok_or_else(|| HostError::invalid("Missing audio offset"))?;
    if offset > MAX_AUDIO || (offset != 0 && generation.is_none()) { return Err(HostError::invalid("Invalid audio window")); }
    let state = app.state::<PlayerState>();
    let unavailable = || HostError::new(ErrorCode::ServiceUnavailable, "Complete current local audio is not available for analysis");
    let current = |expected| -> Result<_> {
        let backend = state.inner.lock().map_err(|_| unavailable())?;
        let selected = select(&backend, hint, expected).ok_or_else(unavailable)?;
        if state.playback_status.load(Ordering::Acquire) == 0 { return Err(unavailable()); }
        Ok((selected, backend.current_source.clone().ok_or_else(unavailable)?))
    };
    let (id, source) = current(generation)?;
    let mut reader = files::open(app, &source).map_err(|_| unavailable())?;
    let total = reader.len().map_err(|_| unavailable())?;
    if total == 0 || total > MAX_AUDIO || offset >= total { return Err(unavailable()); }
    reader.seek(SeekFrom::Start(offset)).map_err(|_| unavailable())?;
    let mut bytes = vec![0; (total - offset).min(CHUNK) as usize];
    reader.read_exact(&mut bytes).map_err(|_| unavailable())?;
    current(Some(id))?;
    context.check()?;
    let next = offset + bytes.len() as u64;
    Ok(json!({ "generation": id, "size": total, "dataBase64": STANDARD.encode(bytes), "nextOffset": next, "eof": next == total }))
}
