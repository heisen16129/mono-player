use crate::models::plugin_host::{HostError,Result};
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use serde_json::{Value,json};
use tauri::Manager;
const ID:&str="mono.plugin-manager-host-service";
mod operations;
mod open_package;
mod availability;
mod readme;
mod marketplace;
pub(crate) mod profiles;
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl super::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 let spec:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/plugin-manager-remote.json")).expect("compiled plugin manager contract");
 let operations_app=app.clone();
 let app=app.clone();
 let method:super::remote::native::Method=std::sync::Arc::new(move|_,context|{
  context.check()?;let state=app.state::<super::commands::HostState>();
  let value=serde_json::to_value(super::runtime_entries::commands::read(&app,&state)?).map_err(|_|HostError::invalid("Cannot encode plugin entries"))?;
  context.check()?;Ok(value)
 });
 let mut entries:std::collections::BTreeMap<String,super::remote::native::Method>=[("snapshot".into(),method)].into();
 for name in spec["methods"].as_object().expect("manager methods").keys().filter(|name|name.as_str()!="snapshot") {
  let app=operations_app.clone();let operation=name.clone();
  entries.insert(name.clone(),std::sync::Arc::new(move|params,context|operations::call(&app,&operation,params,context)));
 }
 let policies:Policies=[(ID.into(),entries.keys().map(|name|(name.clone(),vec!["services.call".into()])).collect())].into();
 let methods:Methods=[(ID.into(),entries)].into();
 let events:Policies=[(ID.into(),["changed","catalogChanged","profileChanged","configChanged",open_package::OPEN].into_iter().map(|name|(name.into(),vec!["services.subscribe".into()])).collect::<std::collections::BTreeMap<_,_>>().into())].into();
 super::remote::builtin::mount(db,life,registry,include_bytes!("manifest.json"),&json!([spec]),&policies,&events,methods)
}
pub(crate) fn changed(app:&tauri::AppHandle){
 let app=app.clone();
 tauri::async_runtime::spawn_blocking(move||{
  let Some(state)=app.try_state::<super::commands::HostState>()else{return;};
  if let Ok(mut registry)=state.remote_services.lock(){if registry.rust_provider_binding(ID,ID).is_some(){if let Err(error)=registry.emit_latest_rust(ID,ID,"changed",&Value::Null){eprintln!("[plugin-manager] event failed: {}",error.message);}}};
 });
}

pub(crate) fn ensure(app:&tauri::AppHandle,db:&impl super::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 ensure_with(life, registry, |life, registry| mount(app,db,life,registry))
}

fn ensure_with(life: &mut Lifecycle, registry: &mut Registry,
 mount: impl FnOnce(&mut Lifecycle, &mut Registry) -> Result<Binding>) -> Result<Binding> {
 if let Some(binding) = registry.rust_provider_binding(ID, ID) {
  if life.authorize(&binding.plugin_id, &binding.instance_id, None).is_ok() { return Ok(binding); }
 }
 mount(life, registry)
}


























pub(crate) fn emit(app:&tauri::AppHandle,topic:&str,data:Value){
 if topic=="catalogChanged" { super::ui_theme_service::custom_themes::catalog_changed(app); }
 let Some(state)=app.try_state::<super::commands::HostState>()else{return;};
 if let Ok(mut registry)=state.remote_services.lock(){if topic=="configChanged"{let _=registry.emit_rust(ID,ID,topic,&data);}else{let _=registry.emit_latest_rust(ID,ID,topic,&data);}};
}
