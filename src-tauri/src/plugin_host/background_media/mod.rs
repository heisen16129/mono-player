//! Explicit background business entry; file delivery remains in storage-files.
mod resolve;
pub(crate) mod protocol;
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}},storage_files};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use serde_json::Value;
use std::sync::Arc;
use tauri::Manager;
const SERVICE:&str="mono.background-media-host-service";
const METHODS:&[&str]=&["openConfigured","openWallpaperPreview","openTheme","closeResource"];
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Background media is unavailable")}
fn contract()->Value{serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/background-media-remote.json")).expect("compiled background contract")}
pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,methods:Methods)->Result<Binding>{
    let policies:Policies=[(SERVICE.into(),METHODS.iter().map(|method|((*method).into(),vec!["services.call".into(),"files.read".into()])).collect())].into();
    super::remote::builtin::mount(db,life,registry,include_bytes!("manifest.json"),&serde_json::json!([contract()]),&policies,&Policies::new(),methods)
}
pub(crate) fn implementations(app:&tauri::AppHandle)->Methods{
    [(SERVICE.into(),METHODS.iter().map(|method|{
        let app=app.clone();let method=*method;
        let handler:super::remote::native::Method=Arc::new(move|params,context|{
            context.check()?;

            let host=app.state::<super::commands::HostState>();
            if method=="closeResource"{
                let resources=host.file_resources.lock().map_err(|_|unavailable())?;
                return Ok(Value::Bool(resources.as_ref().is_some_and(|resources|resources.close(params["id"].as_str().unwrap_or(""),&context.access.consumer_binding))));
            }
            let path=if method=="openConfigured"{
                let slot=params["slot"].as_str().unwrap_or("");
                match (params["styleId"].as_str(),params["backgroundId"].as_str()){
                    (Some(style),Some(background))=>resolve::profile(&app,style,background,slot),
                    (None,None)=>{
                        let settings=crate::plugin_host::settings_remote::persistence::read(&app).map_err(|_|unavailable())?.unwrap_or(Value::Null);
                        resolve::configured(&settings,slot)
                    }
                    _=>None,
                }
            }else if method=="openTheme"{
                let themes=crate::plugin_host::storage::application::store::read_value(&app,crate::plugin_host::ui_theme_service::custom_themes::KEY).map_err(|_|unavailable())?.unwrap_or(Value::Null);
                resolve::theme(&themes,params["themeId"].as_str().unwrap_or(""),params["slot"].as_str().unwrap_or(""))
            }else{
                let state=app.state::<crate::plugin_host::wallpaper_remote::wallpaper_engine::WallpaperEngineState>();
                crate::plugin_host::wallpaper_remote::wallpaper_engine::project_preview_path(&state,params["projectId"].as_str().unwrap_or(""))
            }.ok_or_else(||HostError::new(ErrorCode::NotFound,"Background resource not found"))?;
            context.check()?;
            let reader={
                let life=host.lifecycle.lock().map_err(|_|unavailable())?;
                let registry=host.remote_services.lock().map_err(|_|unavailable())?;
                storage_files::open_resolved_reader(&path,&context.access.consumer_binding,&life,&registry)?
            };
            let mut resources=host.file_resources.lock().map_err(|_|unavailable())?;
            if resources.is_none(){*resources=Some(storage_files::Resources::start().map_err(|_|unavailable())?);}
            let mut resource=resources.as_ref().unwrap().open(reader,context.access.clone()).map_err(|_|unavailable())?;
            resource["path"]=Value::String(path.to_string_lossy().into_owned());Ok(resource)
        });(method.into(),handler)
    }).collect())].into()
}


