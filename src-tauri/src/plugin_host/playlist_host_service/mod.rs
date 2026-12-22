use super::{
    commands::HostState, gateway::Binding, library_remote, lifecycle::Lifecycle,
    remote::{builtin, registry::{Policies, Registry}}, repository::Catalog,
};
use crate::models::plugin_host::Result;
use serde_json::{json, Value};
use tauri::Manager;

pub(crate) const SERVICE: &str = "mono.playlist-host-service";
const MANIFEST: &[u8] = include_bytes!("package.json");
pub(crate) const METHODS: &[(&str, &str)] = &[
    ("play", "library.playlist.play"),
    ("playlists", "library.playlists"),
    ("playlistSummaries", "library.playlistSummaries"),
    ("playlist", "library.playlist"),
    ("createPlaylist", "library.playlists.create"),
    ("renamePlaylist", "library.playlists.rename"),
    ("updatePlaylistCover", "library.playlists.cover"),
    ("deletePlaylist", "library.playlists.delete"),
    ("editPlaylistTracks", "library.playlists.tracks"),
];
pub(crate) const CHANGED: &str = "playlistsChanged";

pub(crate) fn mount(app: &tauri::AppHandle, db: &impl Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    let contract: Value = serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/playlist-remote.json"))
        .expect("compiled playlist contract");
    let methods: Policies = [(SERVICE.into(), METHODS.iter().map(|(name, operation)| {
        let mut permissions = vec!["services.call".into()];
        permissions.extend(super::gateway::library_permissions(operation).unwrap().iter().map(|value| (*value).into()));
        ((*name).into(), permissions)
    }).collect())].into();
    let events: Policies = [(SERVICE.into(), [(CHANGED.into(), vec!["services.subscribe".into(), "playlists.read".into()])].into())].into();
    let implementations = library_remote::service_implementations(app, library_remote::operations::dispatch, SERVICE, METHODS);
    builtin::mount(db, life, registry, MANIFEST, &json!([contract]), &methods, &events, implementations)
}

pub(crate) fn emit_changed(app: &tauri::AppHandle) {
    let Some(host) = app.try_state::<HostState>() else { return; };
    if let Ok(mut registry) = host.remote_services.lock() {
        if let Err(error) = registry.emit_rust(SERVICE, SERVICE, CHANGED, &Value::Null) {
            eprintln!("[playlists] event failed: {:?}", error.code);
        }
    };
}
