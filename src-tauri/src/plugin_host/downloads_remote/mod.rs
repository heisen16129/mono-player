//! Explicit Remote surface for compiled download operations.
pub(crate) mod models;
pub(crate) mod state;
pub(crate) mod worker;
pub(crate) mod repository;
pub(crate) mod operations;
pub(crate) mod download_records;
pub(crate) mod downloads;
use super::{gateway::Binding, lifecycle::Lifecycle, remote::{native::Methods, registry::{Policies, Registry}}};
use crate::models::plugin_host::Result;
use serde_json::Value;
pub(crate) use super::remote::builtin::Backend;
pub(crate) const ID: &str = "mono.download-host-service";
pub(crate) const SERVICE: &str = ID;
const MANIFEST: &[u8] = include_bytes!("package.json");
pub(crate) const METHODS: &[(&str, &str)] = &[
    ("play", "downloads.play"),
    ("snapshot", "downloads.snapshot"),
    ("statuses", "downloads.statuses"),
    ("pause", "downloads.pause"),
    ("resume", "downloads.resume"),
    ("retry", "downloads.retry"),
    ("clearRecord", "downloads.records.clear"),
    ("reveal", "downloads.reveal"),
    ("deleteFiles", "downloads.files.delete"),
    ("saveLyrics", "downloads.lyrics.save"),
    ("saveCover", "downloads.covers.save"),
];
fn contract()->Value{
    serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/downloads-remote.json")).expect("compiled downloads contract")
}
fn policies()->Policies{
    [(SERVICE.into(),METHODS.iter().map(|(name,_)|{
        let permissions:&[&str]=match *name{
            "play"=>operations::downloads_play::PERMISSIONS,
            "snapshot"|"statuses"=>&["services.call","downloads.read"],
            "pause"|"resume"=>&["services.call","downloads.read","downloads.control"],
            "retry"=>&["services.call","downloads.read","downloads.control","downloads.enqueue"],
            "clearRecord"=>&["services.call","downloads.read","downloads.records.write"],
            "reveal"=>&["services.call","downloads.read","downloads.reveal"],
            "deleteFiles"=>&["services.call","downloads.read","downloads.records.write","downloads.files.delete"],
            "saveLyrics"=>&["services.call","downloads.lyrics.write"],
            "saveCover"=>&["services.call","downloads.covers.write"],
            _=>unreachable!("compiled download method"),
        };
        ((*name).into(),permissions.iter().map(|permission|(*permission).into()).collect())
    }).collect())].into()
}
fn event_policies()->Policies {
    [(SERVICE.into(), ["event", "progress"].into_iter().map(|topic| {
        (topic.into(), vec!["services.subscribe".into(), "downloads.read".into()])
    }).collect())].into()
}
pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,implementations:Methods)->Result<Binding>{
    super::remote::builtin::mount(db,life,registry,MANIFEST,&serde_json::json!([contract()]),&policies(),&event_policies(),implementations)
}
pub(crate) fn implementations(app:&tauri::AppHandle,backend:Backend)->Methods{
    [(SERVICE.into(),METHODS.iter().map(|(name,business)|{
        let app=app.clone();let business=*business;
        let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{

            context.check()?;
            let request=crate::models::plugin_host::Request{api_version:2,request_id:uuid::Uuid::new_v4().to_string(),method:business.into(),params};
            backend(&app,&request,context)
        });
        ((*name).into(),method)
    }).collect())].into()
}
pub(crate) fn emit(app:&tauri::AppHandle,value:&Value) {
    use tauri::Manager;
    let Some(host)=app.try_state::<super::commands::HostState>() else{return;};
    let binding=host.lifecycle.lock().ok().and_then(|life|life.snapshot().into_iter().find(|instance|instance.plugin_id==ID))
        .map(|instance|Binding{plugin_id:instance.plugin_id,instance_id:instance.instance_id,revision:instance.revision});
    if let Some(binding)=binding {
        if let Ok(mut registry)=host.remote_services.lock() {
            let topic = if value["status"] == "downloading" { "progress" } else { "event" };
            if let Err(error)=registry.emit(&binding,SERVICE,topic,value) {eprintln!("[downloads] event failed: {:?}",error.code);}
        }
    }
}


