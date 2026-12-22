pub(crate) mod models;
pub(crate) mod custom_themes;
pub(crate) mod themes;
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use serde_json::{Value,json};
use tauri::Manager;
mod appearance;
const ID:&str="mono.ui-theme-host-service";
const SERVICE:&str="mono.ui-theme-host-service";
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 let spec:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/ui-theme-service-remote.json")).expect("compiled business contract");
 let appearance=std::sync::Arc::new(std::sync::Mutex::new(appearance::State::default()));
 let names=&[("readAppearance","themes.read"),("publishAppearance","themes.write"),("writeStartupBackground","themes.write"),("listThemes","themes.read"),("saveCustomTheme","themes.write"),("deleteCustomTheme","themes.write"),("selectTheme","themes.write"),("nextTheme","themes.write"),("randomTheme","themes.write"),("listStartupStyles","themes.read"),("selectStartupStyle","themes.write"),("nextStartupStyle","themes.write"),("randomStartupStyle","themes.write")];
 let policies:Policies=[(SERVICE.into(),names.iter().map(|(name,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into();
 let implementations:Methods=[(SERVICE.into(),names.iter().map(|(name,_)|{let app=app.clone();let name=*name;let appearance=appearance.clone();let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{context.check()?;let value=if name=="readAppearance"{appearance.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Theme appearance unavailable"))?.read()?}else if name=="publishAppearance"{
  if context.access.consumer_binding.plugin_id!="mono.theme-ui"{return Err(HostError::new(ErrorCode::PermissionDenied,"Only the theme renderer can publish appearance"));}
  let snapshot=appearance.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Theme appearance unavailable"))?.publish(params["appearance"].clone());
  if let Ok(mut registry)=app.state::<super::commands::HostState>().remote_services.lock(){let _=registry.emit_latest_rust(ID,SERVICE,"appearanceChanged",&snapshot);}
  Value::Null
 }else{
  if name=="selectStartupStyle" && context.access.consumer_binding.plugin_id!="mono.startup-style-ui" {
   return Err(HostError::new(ErrorCode::PermissionDenied,"Only the startup style picker can change the startup page"));
  }
  dispatch(&app,name,&params)?
 };context.check()?;Ok(value)});(name.into(),method)}).collect())].into();
 let events:Policies=[(SERVICE.into(),["changed","appearanceChanged"].into_iter().map(|name|(name.into(),vec!["services.subscribe".into(),"themes.read".into()])).collect::<std::collections::BTreeMap<_,_>>().into())].into();
 super::remote::builtin::mount(db,life,registry,include_bytes!("package.json"),&json!([spec]),&policies,&events,implementations)
}
fn decode<T:serde::de::DeserializeOwned>(value:&Value)->Result<T>{serde_json::from_value(value.clone()).map_err(|_|HostError::invalid("Invalid business request"))}
fn response<T:serde::Serialize>(response:crate::api_response::ApiResponse<T>)->Result<Value>{if response.code!=1{return Err(HostError::new(ErrorCode::ServiceUnavailable,response.message));}serde_json::to_value(response.data).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode response"))}
fn dispatch(app:&tauri::AppHandle,method:&str,params:&Value)->Result<Value>{match method{
 "writeStartupBackground"=>{super::storage::application::records::write(app,"theme","settings","startup-background",params["value"].clone()).map_err(|error|HostError::new(ErrorCode::ServiceUnavailable,error))?;Ok(Value::Null)},
        "listStartupStyles"=>super::startup_styles::dispatch(app,None),
        "nextStartupStyle" | "randomStartupStyle" => super::startup_styles::cycle(app, method == "randomStartupStyle"),
        "selectStartupStyle"=>super::startup_styles::dispatch(app,Some(params["id"].as_str().ok_or_else(||HostError::invalid("Missing startup style ID"))?)),
        "listThemes"=>response(crate::plugin_host::ui_theme_service::custom_themes::theme_list(app.clone())),
        "saveCustomTheme"=>response(crate::plugin_host::ui_theme_service::custom_themes::theme_upsert(app.clone(),decode(&params["theme"])?,decode(&params["activate"])?)),
        "deleteCustomTheme"=>response(crate::plugin_host::ui_theme_service::custom_themes::theme_remove(app.clone(),decode(&params["id"])?)),
        "nextTheme" | "randomTheme" => response(custom_themes::theme_cycle(app.clone(), method == "randomTheme")),
        "selectTheme"=>response(crate::plugin_host::ui_theme_service::custom_themes::theme_select(app.clone(),decode(&params["id"])?)),
 _=>Err(HostError::new(ErrorCode::NotFound,"Unknown business method")),
}}
pub(crate) fn ensure(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{if let Some(binding)=registry.rust_provider_binding(ID,SERVICE){if life.authorize(&binding.plugin_id,&binding.instance_id,None).is_ok(){return Ok(binding);}}mount(app,db,life,registry)}

pub(crate) fn changed(app:&tauri::AppHandle){
 let Some(host)=app.try_state::<super::commands::HostState>()else{return;};
 if let Ok(mut registry)=host.remote_services.lock(){if registry.rust_provider_binding(ID,SERVICE).is_some(){if let Err(error)=registry.emit_latest_rust(ID,SERVICE,"changed",&Value::Null){eprintln!("[theme] event failed: {}",error.message);}}};
}
