pub(crate) mod repository;
pub(crate) mod service;
use tauri::Manager;
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use serde_json::{Value,json};
const ID:&str="mono.search-history-host-service";
const SERVICE:&str="mono.search-history-host-service";
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 let spec:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/history-remote.json")).expect("compiled business contract");
 let names=&[("updateSearchHistory","history.write")];
 let policies:Policies=[(SERVICE.into(),names.iter().map(|(name,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into();
 let implementations:Methods=[(SERVICE.into(),names.iter().map(|(name,_)|{let app=app.clone();let name=*name;let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{context.check()?;let value=dispatch(&app,name,&params)?;context.check()?;Ok(value)});(name.into(),method)}).collect())].into();
 super::remote::builtin::mount(db,life,registry,include_bytes!("manifest.json"),&json!([spec]),&policies,&Policies::new(),implementations)
}
fn decode<T:serde::de::DeserializeOwned>(value:&Value)->Result<T>{serde_json::from_value(value.clone()).map_err(|_|HostError::invalid("Invalid business request"))}
fn response<T:serde::Serialize>(response:crate::api_response::ApiResponse<T>)->Result<Value>{if response.code!=1{return Err(HostError::new(ErrorCode::ServiceUnavailable,response.message));}serde_json::to_value(response.data).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode response"))}
fn dispatch(app:&tauri::AppHandle,method:&str,params:&Value)->Result<Value>{match method{
        "updateSearchHistory"=>response(crate::plugin_host::history_remote::service::update_search_history(app.state(),decode(&params["action"])?,decode(&params["keyword"])?,decode(&params["limit"])?)),
 _=>Err(HostError::new(ErrorCode::NotFound,"Unknown business method")),
}}
pub(crate) fn ensure(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{if let Some(binding)=registry.rust_provider_binding(ID,SERVICE){if life.authorize(&binding.plugin_id,&binding.instance_id,None).is_ok(){return Ok(binding);}}mount(app,db,life,registry)}
