//! Cover business references are resolved only inside the host-managed cover cache.
pub(crate) mod models;
pub(crate) mod covers;
mod resolve;
mod read;
mod palette;
pub(crate) mod protocol;
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}},storage_files};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use serde_json::Value;
use std::sync::Arc;
use tauri::Manager;
const SERVICE:&str="mono.artwork-service";
const METHODS:&[&str]=&["open","close","palette","readRemote"];
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Cover resource unavailable")}
pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,methods:Methods)->Result<Binding>{
    let contract:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/artwork-remote.json")).expect("compiled artwork contract");
    let policies:Policies=[(SERVICE.into(),METHODS.iter().map(|method|((*method).into(),vec!["services.call".into(),"files.read".into()])).collect())].into();
    super::remote::builtin::mount(db,life,registry,include_bytes!("manifest.json"),&serde_json::json!([contract]),&policies,&Policies::new(),methods)
}
pub(crate) fn implementations(app:&tauri::AppHandle)->Methods{
    [(SERVICE.into(),METHODS.iter().map(|method|{
        let app=app.clone();let method=*method;
        let handler:super::remote::native::Method=Arc::new(move|params,context|{
            context.check()?;
            if method=="readRemote"{return read::read(&app,&params,context);}
            if method=="palette"{return palette::read(&app.state::<super::storage::domain::Domains>(),&params,&super::storage::sqlite::Control::from_remote(context));}
            let host=app.state::<super::commands::HostState>();
            if method=="close"{
                let resources=host.file_resources.lock().map_err(|_|unavailable())?;
                return Ok(Value::Bool(resources.as_ref().is_some_and(|resources|resources.close(params["id"].as_str().unwrap_or(""),&context.access.consumer_binding))));
            }
            let player=app.state::<crate::plugin_host::playback_remote::player::PlayerState>();let cache=player.cache_dir().map_err(|_|unavailable())?;let root=crate::plugin_host::playback_remote::player::mono_cache_dir(&cache);
            let mut path=resolve::reference(&root,params["artwork"].as_str().unwrap_or("" )).ok_or_else(||HostError::new(ErrorCode::PermissionDenied,"Cover reference is outside the managed cache"))?;
            if !storage_files::local::is_file(&path) && resolve::original(&root,&path).is_none(){
                if let Some(id)=params["trackId"].as_i64(){
                    let audio=crate::plugin_host::library_remote::repository::library_domain::track_path(&app.state::<super::storage::domain::Domains>(),id,&super::storage::sqlite::Control::from_remote(context))?;
                    if let Some(audio)=audio{
                        let audio=std::path::Path::new(&audio);
                        if path.file_stem().and_then(|stem|stem.to_str())==Some(crate::plugin_host::artwork::covers::cover_cache_key(audio).as_str()){
                            context.check()?;let _=crate::plugin_host::artwork::covers::cached_cover_files_in(&cache,audio).map_err(|_|unavailable())?;
                        }
                    }
                }
            }
            if params["original"]==true || !storage_files::local::is_file(&path){if let Some(original)=resolve::original(&root,&path){path=original;}}
            context.check()?;
            if !player.cache_dir_is_current(&cache){return Err(unavailable());}
            let (reader, loopback)={
                let life=host.lifecycle.lock().map_err(|_|unavailable())?;
                let consumer=&context.access.consumer_binding;
                let loopback=life.authorize(&consumer.plugin_id,&consumer.instance_id,None)?.host_owned;
                let registry=host.remote_services.lock().map_err(|_|unavailable())?;
                (storage_files::open_resolved_reader(&path,consumer,&life,&registry)?,loopback)
            };
            let mut resources=host.file_resources.lock().map_err(|_|unavailable())?;
            if resources.is_none(){*resources=Some(storage_files::Resources::start().map_err(|_|unavailable())?);}
            resources.as_ref().unwrap().open_image(reader,context.access.clone(),loopback).map_err(|_|unavailable())
        });(method.into(),handler)
    }).collect())].into()
}


