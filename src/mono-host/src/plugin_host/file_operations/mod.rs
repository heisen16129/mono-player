mod managed;
pub use managed::{ManagedDirectory,ManagedFile};
pub fn reveal_file(path: &std::path::Path) -> std::result::Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg("/select,")
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let Some(parent) = path.parent() else {
            return Err("无法打开歌曲所在文件夹。".to_string());
        };

        std::process::Command::new("xdg-open")
            .arg(parent)
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    }
}


/// Process-local worker authorization is created only by native host code.
pub fn worker_scope(root:std::path::PathBuf,lease:std::sync::Weak<std::sync::atomic::AtomicBool>)->ManagedDirectory{ManagedDirectory::issued(root,lease)}

use super::{lifecycle::Lifecycle,remote::registry::Registry};
use crate::models::plugin_host::{Result,HostError,ErrorCode};
const SERVICE: &str = "mono.file-operations-host-service";
fn unavailable()->HostError { HostError::new(ErrorCode::ServiceUnavailable,"File operations unavailable") }
pub fn managed_directory(root:std::path::PathBuf,life:&Lifecycle,registry:&Registry)->Result<ManagedDirectory>{
    let binding=registry.rust_provider_binding("mono.file-operations-host-service",SERVICE).ok_or_else(unavailable)?;
    let provider=life.authorize(&binding.plugin_id,&binding.instance_id,None)?;
    Ok(ManagedDirectory::issued(root,provider.lease()))
}

mod targets;
mod selections;
pub use targets::Targets;
pub use selections::Selections;

mod platform;


use super::{gateway::Binding, remote::native::Methods,remote::registry::Policies};
use serde_json::Value;
use std::sync::Arc;

const METHODS: &[(&str, &str)] = &[("revealFile", "files.directory.open"), ("openDirectory", "files.directory.open"), ("beginSelection", "files.select"), ("readSelection", "files.select"), ("cancelSelection", "files.select"), ("stat","files.read"), ("listDirectory","files.read"), ("readChunk","files.read"), ("writeChunk","files.write"), ("createFile","files.write"), ("createDirectory","files.write"), ("rename","files.write"), ("remove","files.delete"), ("releaseEntry","files.select")];
fn contract() -> Value { serde_json::from_slice(include_bytes!("../../../contracts/src/file-operations-remote.json")).expect("compiled file operations contract") }
fn policies() -> Policies { [(SERVICE.into(), METHODS.iter().map(|(method, permission)| ((*method).into(), vec!["services.call".into(), (*permission).into()])).collect())].into() }
fn permissions(method: &str, permission: &'static str, params: &Value) -> Vec<&'static str> {
    let mut permissions = vec!["services.call", permission];
    if method == "remove" && params["recursive"] == true { permissions.push("files.delete.recursive"); }
    permissions
}
pub fn mount(db: &impl crate::plugin_host::repository::Catalog, life: &mut Lifecycle, registry: &mut Registry, methods: Methods) -> Result<Binding> {
    super::remote::builtin::mount(db, life, registry, include_bytes!("package.json"), &serde_json::json!([contract()]), &policies(), &Policies::new(), methods)
}

pub fn implementations(app: &crate::context::HostContext) -> Methods {
    [(SERVICE.into(), METHODS.iter().map(|(method, permission)| {
        let app = app.clone(); let method = *method; let permission = *permission;
        let handler: super::remote::native::Method = Arc::new(move |params, context| {
            let host = app.state::<super::commands::HostState>();
            let permissions=permissions(method,permission,&params);
            super::requests::authorized_instance(&host.lifecycle, &context.access.consumer_binding, &permissions, |instance| {
                context.check()?;
                match method {
                    "revealFile" => {
                        let path=params["path"].as_str().ok_or_else(||HostError::invalid("Missing file path"))?;
                        if path.contains('\0') || path.len()>32768 || !std::path::Path::new(path).is_absolute(){return Err(HostError::invalid("Expected an absolute file path"));}
                        context.check()?;
                        super::storage_files::local::reveal_file(std::path::Path::new(path)).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Unable to reveal file"))?;
                        Ok(Value::Null)
                    },
                    "openDirectory" => { let path = platform::directory(&params)?; context.check()?; platform::open_directory(&path)?; Ok(Value::Null) },
                    "beginSelection" => {
                        let options = platform::options(&params)?;
                        let pool = Arc::clone(&host.file_selections);
                        let id = pool.lock().map_err(|_| unavailable())?.begin(context.access.clone())?;
                        let callback_id = id.clone();
                        // Each call returns promptly; the user is not limited by the RPC's 30-second deadline.
                        platform::select(&app, options, move |result| { if let Ok(mut selections) = pool.lock() { selections.finish(&callback_id, result); } });
                        Ok(serde_json::json!({"selectionId":id}))
                    },
                    "readSelection" | "cancelSelection" => {
                        let id = params["selectionId"].as_str().ok_or_else(|| HostError::invalid("Missing selection identifier"))?;
                        let mut pool = host.file_selections.lock().map_err(|_| unavailable())?;
                        if method == "readSelection" {
                            let result=pool.read(id, &context.access.consumer_binding)?;
                            let entries=if result["done"]==true && !result["paths"].is_null(){
                                let paths:Vec<String>=serde_json::from_value(result["paths"].clone()).map_err(|_|HostError::invalid("Invalid selected paths"))?;
                                Some(host.file_targets.lock().map_err(|_|unavailable())?.selected(paths,context.access)?)
                            }else{None};
                            Ok(serde_json::json!({"done":result["done"],"entries":entries}))
                        }
                        else { pool.cancel(id, &context.access.consumer_binding)?; Ok(Value::Null) }
                    },
                    _ => {
                        let library_file = |path: &str| -> Result<bool> {
                            if !instance.permissions.contains("library.read") { return Ok(false); }
                            let Some(domains) = &host.domains else { return Ok(false); };
                            super::library_remote::repository::library_domain::contains_local_path(domains,path.to_owned(),&super::storage::sqlite::Control::from_remote(context))
                        };
                        host.file_targets.lock().map_err(|_|unavailable())?.dispatch(method,&params,context.access,&||context.check(),&library_file)
                    },
                }
            })
        }); (method.into(), handler)
    }).collect())].into()
}
