//! Cover business references are resolved only inside the host-managed cover cache.
pub(crate) mod models;
pub(crate) mod covers;
mod resolve;
mod source;
mod read;
mod palette;
pub(crate) mod protocol;
pub(crate) mod list_artwork;
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}},storage_files};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use serde_json::Value;
use std::sync::Arc;
use tauri::Manager;
const SERVICE:&str="mono.artwork-host-service";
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
            let player=app.state::<crate::plugin_host::playback_remote::player::PlayerState>();let cache=player.cache_dir();let root=crate::plugin_host::playback_remote::player::mono_cache_dir(&cache);
            let data_root = crate::paths::data(app.path()).map_err(|_| unavailable())?;
            let cover_reference = params["artwork"].as_str().unwrap_or("");
            let (reference, params) = if let Some(id) = protocol::track_original_reference(cover_reference) {
                if params.get("trackId").is_some() && params["trackId"].as_i64() != Some(id) {
                    return Err(HostError::invalid("Cover track identity does not match"));
                }
                super::requests::authorized_all(&host.lifecycle, &context.access.consumer_binding,
                    &["library.read"], || context.check())?;
                let control = super::storage::sqlite::Control::from_remote(context);
                let (_, stored) = super::library_remote::repository::library_domain::track_artwork_source(
                    &app.state::<super::storage::domain::Domains>(), id, &control,
                )?.ok_or_else(unavailable)?;
                let reference = stored.ok_or_else(unavailable)?;
                (reference, serde_json::json!({ "original": true, "trackId": id }))
            } else {
                (cover_reference.to_owned(), params)
            };
            let path=resolve::reference(&root,&data_root,&reference).ok_or_else(||HostError::new(ErrorCode::PermissionDenied,"Cover reference is outside the managed cache"))?;
            let (path, original_bytes) = source::open(&app, &params, context, &cache, &root, &data_root, path)?;
            context.check()?;
            let lease = if original_bytes.is_none() && path.starts_with(&root) {
                Some(super::cache_host_service::files::read_lease(&path).map_err(|_| unavailable())?)
            } else {
                None
            };
            let (reader, loopback) = {
                let life = host.lifecycle.lock().map_err(|_| unavailable())?;
                let consumer = &context.access.consumer_binding;
                let loopback = life.authorize(&consumer.plugin_id, &consumer.instance_id, None)?.host_owned;
                let registry = host.remote_services.lock().map_err(|_| unavailable())?;
                let reader = if let Some(bytes) = original_bytes {
                    storage_files::open_image_bytes(bytes, consumer, &life, &registry)?
                } else {
                    let reader = storage_files::open_resolved_reader(&path, consumer, &life, &registry)?;
                    if let Some(lease) = lease {
                        reader.with_cache_lease(lease)
                    } else {
                        reader
                    }
                };
                (reader, loopback)
            };
            let mut resources=host.file_resources.lock().map_err(|_|unavailable())?;
            if resources.is_none(){*resources=Some(storage_files::Resources::start().map_err(|_|unavailable())?);}
            resources.as_ref().unwrap().open_image(reader,context.access.clone(),loopback).map_err(|_|unavailable())
        });(method.into(),handler)
    }).collect())].into()
}


