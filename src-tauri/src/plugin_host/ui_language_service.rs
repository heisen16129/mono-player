use crate::models::plugin_host::{ErrorCode,HostError,Result};
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use serde_json::{Value,json};
use tauri::Manager;
const ID:&str="mono.ui-language-service";
const SERVICE:&str="mono.ui-language-service";
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 let spec:Value=serde_json::from_slice(include_bytes!("../../../packages/plugin-contracts/src/ui-language-remote.json")).expect("compiled business contract");
 let names=&[("snapshot","services.call"),("publish","services.call")];
 let state=std::sync::Arc::new(std::sync::Mutex::new(json!({"locale":"en-US","packs":[]})));
 let policies:Policies=[(SERVICE.into(),names.iter().map(|(name,permission)|((*name).into(),vec![(*permission).into()])).collect())].into();
 let implementations:Methods=[(SERVICE.into(),names.iter().map(|(name,_)|{let app=app.clone();let state=state.clone();let name=*name;let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{context.check()?;if name=="publish" {if context.access.consumer_binding.plugin_id!="mono.ui-language" {return Err(HostError::new(ErrorCode::PermissionDenied,"Only the language plugin may publish"));}
 *state.lock().map_err(|_|HostError::invalid("Language state unavailable"))?=params.clone();
 if let Some(host)=app.try_state::<super::commands::HostState>() {if let Ok(mut registry)=host.remote_services.lock(){registry.emit_latest_rust(ID,SERVICE,"changed",&params)?;}}}
 let value=state.lock().map_err(|_|HostError::invalid("Language state unavailable"))?.clone();context.check()?;Ok(value)});(name.into(),method)}).collect())].into();
 let events:Policies=[(SERVICE.into(),[("changed".into(),vec!["services.subscribe".into()])].into())].into();
 super::remote::builtin::mount(db,life,registry,include_bytes!("ui_language_service/manifest.json"),&json!([spec]),&policies,&events,implementations)
}
pub(crate) fn ensure(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{if let Some(binding)=registry.rust_provider_binding(ID,SERVICE){if life.authorize(&binding.plugin_id,&binding.instance_id,None).is_ok(){return Ok(binding);}}mount(app,db,life,registry)}

