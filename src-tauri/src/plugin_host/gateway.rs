use super::lifecycle::Lifecycle;
use crate::models::plugin_host::{ErrorCode, HostError, Request, Result, API_VERSION};
use serde_json::{json, Value};

pub(crate) mod media;

// Created by the host after verifying an activation; never deserialized from a request.
#[derive(Debug,Clone)]
pub(crate) struct Binding {
    pub plugin_id: String,
    pub instance_id: String,
    pub revision: String,
}

pub(crate) fn library_permissions(method:&str) -> Option<&'static [&'static str]> {
    match method {
        "library.directories.read"=>Some(&["library.directories.read"]),
        "library.directories.remove"=>Some(&["library.read","library.directories.read","library.directories.remove"]),
        "library.tracks.deleteLocal"=>Some(&["library.read","library.tracks.delete"]),
        "library.directories.write"=>Some(&["library.directories.read","library.directories.write","library.read","favorites.write","playlists.write"]),
        "library.scan.state"|"library.scan.result"=>Some(&["library.scan.read"]),
        "library.scan.watch"|"library.scan.start"=>Some(&["library.scan.read","library.scan.write"]),
        "library.scan.cancel"=>Some(&["library.scan.read","library.scan.control"]),
        "library.list"|"library.listArtistTracks"|"library.listAlbumTracks"|"library.listFolderTracks"|"library.latest"|"library.recent"|"library.search"|"library.statistics"|"library.overview"|"library.folderSummaries"=>Some(&["library.read"]),
        "library.favorites"=>Some(&["favorites.read"]),
        "library.play"=>Some(&["library.read","playback.read","playback.control","playback.queue.write"]),
        "library.favorites.play"=>Some(&["favorites.read","playback.read","playback.control","playback.queue.write"]),
        "library.playlist.play"=>Some(&["playlists.read","playback.read","playback.control","playback.queue.write"]),
        "library.playlists"|"library.playlistSummaries"|"library.playlist"=>Some(&["playlists.read"]),
        "library.favorites.add"|"library.favorites.remove"=>Some(&["favorites.read","favorites.write"]),
        "library.playlists.create"|"library.playlists.rename"|"library.playlists.cover"|"library.playlists.delete"|"library.playlists.tracks"=>Some(&["playlists.read","playlists.write"]),
        _=>None,
    }
}



pub(crate) fn dispatch_with(
    lifecycle: &Lifecycle,
    binding: &Binding,
    raw: &[u8],
    backend: impl FnOnce(&Request) -> Result<Value>,
) -> Result<Value> {
    let request: Request =
        serde_json::from_slice(raw).map_err(|_| HostError::invalid("Invalid request structure"))?;
    if request.api_version != API_VERSION {
        return Err(HostError::new(
            ErrorCode::Unsupported,
            "Unsupported host API",
        ));
    }
    if request.request_id.is_empty()
        || request.request_id.len() > 128
        || !request
            .request_id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    {
        return Err(HostError::invalid("Invalid request ID"));
    }
    if request.method.is_empty()
        || request.method.len() > 128
        || !request.method.as_bytes()[0].is_ascii_lowercase()
        || !request
            .method
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'.')
    {
        return Err(HostError::invalid("Invalid method name"));
    }
    let instance = lifecycle.authorize(&binding.plugin_id, &binding.instance_id, None)?;
    if instance.revision != binding.revision {
        return Err(HostError::new(
            ErrorCode::PluginDisabled,
            "Package revision changed",
        ));
    }
    match request.method.as_str() {
        "services.catalog"|"services.resources.read"|"services.resources.prepare"|"services.resources.release"|"services.resolve"|"services.call"|"services.release"|"services.events.subscribe"|"services.events.activate"|"services.events.ack"|"services.events.unsubscribe"|"services.operations.status"|"services.operations.read"|"services.operations.list"=>backend(&request),
        "host.describe" => {
            if !request
                .params
                .as_object()
                .is_some_and(|params| params.is_empty())
            {
                return Err(HostError::invalid("host.describe accepts an empty object"));
            }
            let mut methods = vec!["host.describe"];
            if instance.permissions.contains("tasks.read"){methods.extend(["services.operations.read","services.operations.list"]);}
            if instance.permissions.contains("storage.read"){methods.extend(["storage.domain.get","storage.kv.get","storage.kv.list","storage.kv.changes"]);}
            if instance.permissions.contains("storage.write"){methods.extend(["storage.kv.set","storage.kv.delete"]);}
            if instance.permissions.contains("config.read"){methods.push("config.get");}
            if instance.permissions.contains("config.write"){methods.push("config.set");}
            Ok(json!({"apiVersion":API_VERSION,"pluginId":instance.plugin_id,"instanceId":instance.instance_id,"permissions":instance.permissions,"methods":methods}))
        }
        method if method.starts_with("downloads.")=>Err(HostError::new(ErrorCode::PermissionDenied,"Downloads require explicit Remote service access")),
        method if method.starts_with("desktop.")=>Err(HostError::new(ErrorCode::PermissionDenied,"Desktop business requires explicit Remote service access")),
        method if method.starts_with("sources.")=>Err(HostError::new(ErrorCode::PermissionDenied,"Source access requires explicit Remote service access")),
        "library.events.subscribe" | "library.events.unsubscribe" => Err(HostError::new(ErrorCode::PermissionDenied,"Library events require explicit Remote service access")),
        method if method.starts_with("playback.") => Err(HostError::new(ErrorCode::PermissionDenied,"Playback requires explicit Remote service access")),
        method if library_permissions(method).is_some() => Err(HostError::new(ErrorCode::PermissionDenied,"Library operations require explicit Remote service access")),
        "lyrics.local.resolve" => Err(HostError::new(ErrorCode::PermissionDenied,"Local lyrics requires explicit Remote service access")),
        "storage.domain.get" | "storage.kv.get" | "storage.kv.set" | "storage.kv.delete" | "storage.kv.list" | "storage.kv.changes" => {
            let permission = if matches!(request.method.as_str(),"storage.domain.get"|"storage.kv.get"|"storage.kv.list"|"storage.kv.changes") { "storage.read" } else { "storage.write" };
            lifecycle.authorize(&binding.plugin_id,&binding.instance_id,Some(permission))?;
            backend(&request)
        }
        "config.get" | "config.set" => {
            let permission = if request.method == "config.get" { "config.read" } else { "config.write" };
            lifecycle.authorize(&binding.plugin_id,&binding.instance_id,Some(permission))?;
            backend(&request)
        }
        _ => Err(HostError::new(
            ErrorCode::NotFound,
            "Host method is not registered",
        )),
    }
}


