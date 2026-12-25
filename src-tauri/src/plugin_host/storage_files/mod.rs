//! Explicit file storage provider. Existing business file paths are not redirected.
mod store;
mod named;
mod task_files;
mod staging;
pub(crate) mod local;
mod local_handles;
pub(crate) use local_handles::LocalFile;
pub(crate) use task_files::{TaskFiles,PendingFile};
pub(crate) use named::{write_named,write_unique,WriteFailure};

pub(crate) fn managed_scope(root:std::path::PathBuf,life:&Lifecycle,registry:&Registry)->Result<ManagedDirectory>{
    let binding=registry.rust_provider_binding("mono.file-storage-host-service",SERVICE).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"File storage unavailable"))?;
    let storage=life.authorize(&binding.plugin_id,&binding.instance_id,None)?;
    Ok(super::file_operations::managed_directory(root,life,registry)?.bound_to(storage.lease()))
}
mod reader;
mod http_resource;
pub(crate) mod image_protocol;
pub(crate) use http_resource::{Resources, range as resource_range};
mod sessions;
mod read_transport;
pub(crate) use read_transport::ReadTransport;
mod read_client;
pub(crate) use read_client::SessionReader;
pub(crate) use read_client::ReadDescriptor;
pub(crate) use sessions::ReadSessions;
pub(crate) use reader::Reader;
mod record_stream;
pub(crate) use record_stream::{RecordStream,StreamOptions};

use super::{gateway::Binding, lifecycle::Lifecycle, remote::{native::Methods, registry::{Policies, Registry}}};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde_json::Value;
use std::sync::{Arc, Mutex};
use super::{cache_host_service as cache, file_operations::ManagedDirectory};
use tauri::Manager;
pub(super) const SERVICE: &str = "mono.file-storage-host-service";
const METHODS: &[(&str, &str)] = &[
    ("getPluginDataDirectory", "storage.files.read"),
    ("openResource", "files.read"), ("closeResource", "files.read"),
    ("begin", "storage.files.write"), ("writeChunk", "storage.files.write"),
    ("commit", "storage.files.write"), ("abort", "storage.files.write"),
    ("stat", "storage.files.read"), ("readChunk", "storage.files.read"),
    ("list", "storage.files.read"), ("delete", "storage.files.delete"),
];
fn contract() -> Value { serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/storage-files-remote.json")).expect("compiled file storage contract") }
fn policies() -> Policies {
    let methods = METHODS.iter().map(|(name, permission)| {
        ((*name).into(), vec!["services.call".into(), (*permission).into()])
    }).chain(cache::METHODS.iter().map(|(name, _, permissions)| {
        let grants = std::iter::once("services.call").chain(permissions.iter().copied()).map(str::to_owned).collect();
        ((*name).into(), grants)
    })).collect();
    [(SERVICE.into(), methods)].into()
}
pub(crate) fn mount(app: &tauri::AppHandle, db: &impl crate::plugin_host::repository::Catalog, life: &mut Lifecycle, registry: &mut Registry, files: ManagedDirectory) -> Result<Binding> {
    let events: Policies = [(SERVICE.into(), [("cacheChanged".into(), vec!["services.subscribe".into(), "playback.cache.read".into()])].into())].into();
    let binding = super::remote::builtin::mount(db, life, registry, include_bytes!("package.json"), &serde_json::json!([contract()]), &policies(), &events, implementations(app, files))?;
    cache::watch_changes(app, binding.clone());
    Ok(binding)
}
/// Pure file-bucket endpoints, shared by desktop assembly and Node transport tests.
pub(crate) fn bucket_implementations(files:ManagedDirectory,lifecycle:Arc<Mutex<Lifecycle>>)->Methods{
    let store=Arc::new(Mutex::new(store::Store::new(files)));
    [(SERVICE.into(),METHODS.iter().filter(|(name,_)|!matches!(*name,"openResource"|"closeResource"|"getPluginDataDirectory")).map(|(name,permission)|{
        let store=store.clone();let lifecycle=lifecycle.clone();let name=*name;let permission=*permission;
        let method:super::remote::native::Method=Arc::new(move|params,context|{
            super::requests::authorized_all(&lifecycle,&context.access.consumer_binding,&["services.call",permission],||{
                context.check()?;
                store.lock().map_err(|_|HostError::new(ErrorCode::Internal,"File storage unavailable"))?
                    .dispatch(name,&params,&context.access.consumer_binding,context.access.consumer_lease(),&||context.check())
            })
        });(name.into(),method)
    }).collect())].into()
}
pub(crate) fn implementations(app:&tauri::AppHandle,files:ManagedDirectory)->Methods{
    let mut methods=bucket_implementations(files,app.state::<super::commands::HostState>().lifecycle.clone());
    for name in ["openResource","closeResource"]{
        let app=app.clone();
        let method:super::remote::native::Method=Arc::new(move|params,context|{
            let host=app.state::<super::commands::HostState>();context.check()?;
                if name=="openResource" {
                    let id=params["id"].as_str().ok_or_else(||HostError::invalid("Missing file reference"))?;
                    let reader={
                        let life=host.lifecycle.lock().map_err(|_|HostError::invalid("File lifecycle unavailable"))?;
                        let registry=host.remote_services.lock().map_err(|_|HostError::invalid("File registry unavailable"))?;
                        host.file_targets.lock().map_err(|_|HostError::invalid("File references unavailable"))?.resource_reader(id,&context.access.consumer_binding,&life,&registry)?
                    };
                    let mut resources=host.file_resources.lock().map_err(|_|HostError::invalid("File resources unavailable"))?;
                    if resources.is_none(){*resources=Some(Resources::start().map_err(|_|HostError::invalid("File transport unavailable"))?);}
                    return resources.as_ref().unwrap().open(reader,context.access.clone()).map_err(|_|HostError::invalid("Unable to open media resource"));
                }
                if name=="closeResource" {
                    let id=params["id"].as_str().ok_or_else(||HostError::invalid("Missing resource reference"))?;
                    let resources=host.file_resources.lock().map_err(|_|HostError::invalid("File resources unavailable"))?;
                    return Ok(Value::Bool(resources.as_ref().is_some_and(|resources|resources.close(id,&context.access.consumer_binding))));
                }
            Err(HostError::invalid("Unknown file resource method"))
        });
        methods.get_mut(SERVICE).unwrap().insert(name.into(),method);
    }
    let service = methods.get_mut(SERVICE).unwrap();
    let data_app=app.clone();
    let data_directory:super::remote::native::Method=Arc::new(move|_,context|{
        context.check()?;
        // No plugin ID argument: callers obtain only their own persistent directory.
        let path=crate::paths::plugin_data(data_app.path(),&context.access.consumer_binding.plugin_id)
            .map_err(|error|HostError::new(ErrorCode::ServiceUnavailable,error.to_string()))?;
        local::create_dir_all(&path).map_err(|error|HostError::new(ErrorCode::ServiceUnavailable,error.to_string()))?;
        context.check()?;
        Ok(serde_json::json!({"path":path.to_str().ok_or_else(||HostError::invalid("Invalid plugin data path"))?}))
    });
    service.insert("getPluginDataDirectory".into(),data_directory);
    for &(name, operation, _) in cache::METHODS {
        service.insert(name.into(), cache::implementation(app, operation));
    }
    methods
}

pub(crate) fn open_record_stream(root:std::path::PathBuf,purpose:&str,options:StreamOptions,life:&Lifecycle,registry:&Registry)->Result<RecordStream>{
    let binding=registry.rust_provider_binding("mono.file-storage-host-service",SERVICE).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"File storage provider is unavailable"))?;
    let storage=life.authorize(&binding.plugin_id,&binding.instance_id,None)?;
    let files=super::file_operations::managed_directory(root,life,registry)?;
    RecordStream::open(files,purpose,storage.lease(),options)
}

pub(super) fn open_image_bytes(bytes: Vec<u8>, consumer: &Binding, life: &Lifecycle, registry: &Registry) -> Result<Reader> {
    let caller = life.authorize(&consumer.plugin_id, &consumer.instance_id, Some("files.read"))?;
    if caller.revision != consumer.revision {
        return Err(HostError::new(ErrorCode::ServiceUnavailable, "Stale file consumer"));
    }
    let binding = registry.rust_provider_binding(SERVICE, SERVICE)
        .ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "File storage provider is unavailable"))?;
    let storage = life.authorize(&binding.plugin_id, &binding.instance_id, None)?;
    Ok(Reader::from_bytes(bytes, storage.lease(), caller.lease()))
}

/// Host-only: the root is supplied by a host-authorized file scope, never RPC input.
pub(crate) fn open_reader(files: &ManagedDirectory, path: &std::path::Path, consumer: &Binding, life: &Lifecycle, registry: &Registry) -> Result<Reader> {
    let caller = life.authorize(&consumer.plugin_id, &consumer.instance_id, Some("files.read"))?;
    if caller.revision != consumer.revision { return Err(HostError::new(ErrorCode::ServiceUnavailable, "Stale file consumer")); }
    let binding = registry.rust_provider_binding("mono.file-storage-host-service", SERVICE).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"File storage provider is unavailable"))?;
    let storage = life.authorize(&binding.plugin_id, &binding.instance_id, None)?;
    let file = files.open(path).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"File reader unavailable"))?;
    Ok(Reader::new(file, storage.lease(), caller.lease()))
}

/// Host-only exact-file handoff after the business service has authorized and resolved it.
/// No directory capability or arbitrary-path Remote endpoint is returned to the consumer.
pub(crate) fn open_resolved_reader(path:&std::path::Path,consumer:&Binding,life:&Lifecycle,registry:&Registry)->Result<Reader>{
    if !path.is_absolute(){return Err(HostError::invalid("Resolved file must be absolute"));}
    let root=path.parent().ok_or_else(||HostError::invalid("Invalid resolved file"))?;
    let files=super::file_operations::managed_directory(root.to_path_buf(),life,registry)?;
    open_reader(&files,path,consumer,life,registry)
}
