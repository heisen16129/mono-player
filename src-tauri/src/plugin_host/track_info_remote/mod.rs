//! Explicit Remote surface for the compiled track information service.
pub(crate) mod metadata_io;
pub(crate) mod operations;
pub(crate) mod metadata;
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use crate::models::plugin_host::Result;
use serde_json::Value;
pub(crate) use super::remote::builtin::Backend;
pub(crate) const SERVICE:&str="mono.track-info-host-service";
const MANIFEST:&[u8]=include_bytes!("manifest.json");
pub(crate) const METHODS:&[(&str,&str,&str)]=&[
    ("updateCover","tracks.cover.update","tracks.metadata.write"),
    ("cropCover","tracks.cover.crop","tracks.metadata.write"),
    ("readCoverOriginal","tracks.cover.original","tracks.metadata.read"),
    ("readAudioInfo","tracks.info.read","tracks.metadata.read"),
    ("updateMetadata","tracks.info.update","tracks.metadata.write"),
    ("refreshDuration","tracks.info.duration","tracks.metadata.write"),
];
fn contract()->Value{serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/track-info-remote.json")).expect("compiled track information contract")}
fn policies()->Policies{[(SERVICE.into(),METHODS.iter().map(|(name,_,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into()}
pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,methods:Methods)->Result<Binding>{
    super::remote::builtin::mount(db,life,registry,MANIFEST,&serde_json::json!([contract()]),&policies(),&Policies::new(),methods)
}
pub(crate) fn implementations(app:&tauri::AppHandle,backend:Backend)->Methods{
    [(SERVICE.into(),METHODS.iter().map(|(name,business,_)|{
        let app=app.clone();let business=*business;
        let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{
            context.check()?;
            let request=crate::models::plugin_host::Request{api_version:2,request_id:uuid::Uuid::new_v4().to_string(),method:business.into(),params};
            let value=backend(&app,&request,context)?;
            Ok(value)
        });((*name).into(),method)
    }).collect())].into()
}





















