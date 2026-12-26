use crate::{
    models::{plugin_host::{HostError, Request, Result}, Track},
    plugin_host::{
        downloads_remote::repository::downloads_domain::playback,
        remote::native::CallContext,
        storage::{domain::Domains, sqlite::Control},
    },
};
use serde_json::{json, Value};
use crate::context::HostContext as AppHandle;

pub const PERMISSIONS: &[&str] = &["services.call", "downloads.read", "playback.read", "playback.control", "playback.queue.write"];

fn downloaded_track_id(id: &str) -> i64 {
    let hash = "download:".encode_utf16().chain(id.encode_utf16()).fold(0i32, |hash, unit| {
        hash.wrapping_mul(31).wrapping_add(i32::from(unit))
    });
    -i64::from(hash).abs().max(1)
}

pub fn tracks(engine: &Domains, control: &Control) -> Result<Vec<Track>> {
    playback::completed(engine, control)?.into_iter().filter_map(|record| {
        let path = record.file_path.filter(|path| !path.trim().is_empty())?;
        Some(serde_json::from_value(json!({
            "id": downloaded_track_id(&record.id), "path": path, "title": record.title,
            "artist": record.artist, "album": record.album, "duration": record.duration,
            "artwork": record.artwork, "sourceId": record.source_id, "sourceName": record.source_name,
        })).map_err(|_| HostError::invalid("Invalid downloaded track")))
    }).collect()
}

pub(super) fn dispatch(app: &AppHandle, request: &Request, context: &CallContext<'_>) -> Result<Value> {
    crate::plugin_host::library_remote::operations::collection_play::dispatch_with_permissions(app, request, context, PERMISSIONS)
}
