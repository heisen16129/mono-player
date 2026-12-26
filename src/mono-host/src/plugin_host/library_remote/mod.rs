pub const ID: &str = "mono.library-host-service";
pub const SERVICE: &str = "mono.library-host-service";
pub const METHODS: &[(&str, &str)] = &[
    ("play", "library.play"),
    ("list", "library.list"), ("latest", "library.latest"), ("recent", "library.recent"),
    ("listArtistTracks", "library.listArtistTracks"),
    ("listAlbumTracks", "library.listAlbumTracks"),
    ("listFolderTracks", "library.listFolderTracks"),
    ("deleteLocalTrack", "library.tracks.deleteLocal"),
    ("overview", "library.overview"), ("folderSummaries", "library.folderSummaries"),
    ("search", "library.search"), ("statistics", "library.statistics"),
    ("directories", "library.directories.read"), ("setDirectories", "library.directories.write"),
    ("removeFolders", "library.directories.remove"),
    ("startScan", "library.scan.start"), ("scanResult", "library.scan.result"),
    ("cancelScan", "library.scan.cancel"), ("scanState", "library.scan.state"), ("watchFolders", "library.scan.watch"),
];
// Explicit Remote surface for the compiled library business service.
pub mod models;
pub mod repository;
pub mod operations;
pub mod library_directories;
pub mod recent_played;
pub mod scanner;
use super::{gateway::Binding, lifecycle::Lifecycle, remote::{native::Methods, registry::{Policies, Registry}}};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde_json::Value;

const MANIFEST: &[u8] = include_bytes!("package.json");
fn contracts() -> Value {
    serde_json::json!([serde_json::from_slice::<Value>(include_bytes!("../../../contracts/src/library-remote.json")).expect("compiled library contract")])
}
fn policies() -> Policies {
    [(SERVICE.into(), METHODS.iter().map(|(method, business)| {
        let mut permissions=vec!["services.call".into()];
        permissions.extend(super::gateway::library_permissions(business).unwrap().iter().map(|value|(*value).into()));
        ((*method).into(), permissions)
    }).collect())].into()
}

pub const EVENTS: &[(&str, &str)] = &[
    ("changed", "library.read"), ("recentChanged", "library.read"),
    ("foldersChanged", "library.scan.read"),
    ("scanProgress", "library.scan.read"),
];
fn event_policies() -> Policies {
    [(SERVICE.into(), EVENTS.iter().map(|(topic, permission)| {
        ((*topic).into(), vec!["services.subscribe".into(), (*permission).into()])
    }).collect())].into()
}

/// Replace the provider generation on application reload; old handles stay revoked.
pub fn mount(db: &impl crate::plugin_host::repository::Catalog, life: &mut Lifecycle, registry: &mut Registry, implementations: Methods) -> Result<Binding> {
    super::remote::builtin::mount(db,life,registry,MANIFEST,&contracts(),&policies(),&event_policies(),implementations)
}
pub use super::remote::builtin::Backend;
pub fn implementations(app: &crate::context::HostContext, backend: Backend) -> Methods {
    service_implementations(app,backend,SERVICE,METHODS)
}
pub(super) fn service_implementations(app:&crate::context::HostContext,backend:Backend,service:&str,methods:&[(&str,&'static str)])->Methods {
    [(service.into(), methods.iter().map(|(name,business)| {
        let app=app.clone();let business=*business;
        let method:super::remote::native::Method=std::sync::Arc::new(move |params,context| {

            context.check()?;
            let request=crate::models::plugin_host::Request{api_version:2,request_id:uuid::Uuid::new_v4().to_string(),method:business.into(),params};
            let value=backend(&app,&request,context)?;
            if business=="library.directories.write"{
                return serde_json::to_string(&value).map(Value::String).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode directory snapshot"));
            }
            Ok(value)
        });
        ((*name).into(),method)
    }).collect())].into()
}

/// Notifications carry no snapshots; consumers read current authoritative state.
use super::remote::events::Delivery;

pub fn emit(app: &crate::context::HostContext, topic: &str, payload: &Value) {
    emit_with_delivery(app, topic, payload, Delivery::Default);
}

pub fn emit_scan_progress(app: &crate::context::HostContext, progress: &models::scan::ScanProgress, result: Option<&models::scan::ScanOutcome>) {
    if let Ok(mut payload) = serde_json::to_value(progress) {
        let delivery = if let Some(result) = result {
            payload["result"] = serde_json::json!(result);
            Delivery::Retain
        } else {
            Delivery::Coalesce
        };
        emit_with_delivery(app, "scanProgress", &payload, delivery);
    }
}

fn emit_with_delivery(app: &crate::context::HostContext, topic: &str, payload: &Value, delivery: Delivery) {
    
    let Some(host) = app.try_state::<super::commands::HostState>() else { return; };
    let binding = host.lifecycle.lock().ok().and_then(|life| life.snapshot().into_iter().find(|instance| instance.plugin_id == ID))
        .map(|instance| Binding { plugin_id: instance.plugin_id, instance_id: instance.instance_id, revision: instance.revision });
    if let Some(binding) = binding {
        if let Ok(mut registry) = host.remote_services.lock() {
            if let Err(error) = registry.emit_with_delivery(&binding, SERVICE, topic, payload, delivery) {
                eprintln!("[library] event failed: {:?}", error.code);
            }
        }
    }
}


