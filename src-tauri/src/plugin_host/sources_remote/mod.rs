pub(crate) mod operations;
pub(crate) mod music;
pub(crate) mod lyrics;
pub(crate) mod download;
// Explicit Remote surface for the compiled source broker.
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use serde_json::Value;
pub(crate) use super::remote::builtin::Backend;
pub(crate) const SERVICE:&str="mono.music-source-host-service";
pub(crate) fn notify_availability(app: &tauri::AppHandle) {
    use tauri::Manager;
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(host) = app.try_state::<super::commands::HostState>() else { return };
        let Some(db) = &host.domains else { return };
        let Ok(life) = host.lifecycle.lock() else { return };
        let Ok(mut registry) = host.remote_services.lock() else { return };
        if let Err(error) = registry.publish_source_availability(db, &life) {
            eprintln!("[music-sources] availability update failed: {}", error.message);
        }
    });
}
const MANIFEST:&[u8]=include_bytes!("manifest.json");
pub(crate) const METHODS:&[(&str,&str,&str)]=&[
    ("listSources","sources.providers","sources.read"),
    ("search","sources.search","sources.search"),
    ("qualities","sources.qualities","sources.qualities"),
    ("resolveMusic","sources.music.resolve","source.media.read"),
    ("downloadMusic","sources.music.download","downloads.enqueue"),
    ("resolveLyrics","sources.lyrics","sources.lyrics"),
    ("resolveCover","sources.covers.resolve","sources.covers.read"),
];
fn contract()->Value{serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/sources-remote.json")).expect("compiled source contract")}
fn policies()->Policies{[(SERVICE.into(),METHODS.iter().map(|(name,_,permission)|((*name).into(),if *name=="downloadMusic"{vec!["services.call".into(),"downloads.read".into(),"downloads.enqueue".into()]}else if *name=="resolveMusic"{vec!["services.call".into(),"source.use".into(),(*permission).into()]}else{vec!["services.call".into(),(*permission).into()]})).collect())].into()}
pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,methods:Methods)->Result<Binding>{
    super::remote::builtin::mount(db,life,registry,MANIFEST,&serde_json::json!([contract()]),&policies(),&[(SERVICE.into(),[("sourcesChanged".into(),vec!["services.subscribe".into()])].into())].into(),methods)
}
pub(crate) fn implementations(app:&tauri::AppHandle,backend:Backend)->Methods{
    [(SERVICE.into(),METHODS.iter().map(|(name,business,_)|{
        let app=app.clone();let business=*business;
        let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{
            context.check()?;
            let request=crate::models::plugin_host::Request{api_version:2,request_id:uuid::Uuid::new_v4().to_string(),method:business.into(),params};
            let value=if business=="sources.music.download"{download::dispatch(&app,&request.params,context)?}else{backend(&app,&request,context)?};
            // Accumulated search pages retain the broker's existing 4 MiB cap;
            // their record count must not consume the generic schema node budget.
            if business=="sources.search"{
                return serde_json::to_string(&value).map(Value::String).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode source search results"));
            }
            Ok(value)
        });((*name).into(),method)
    }).collect())].into()
}
