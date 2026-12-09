//! Namespaced settings service. Business actions live in their owning services.
pub(crate) mod normalize;
pub(crate) mod persistence;
mod model;
mod builtins;
mod records;
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{access::Access,native::{Methods,CallContext},registry::{Policies,Registry}}};
use serde_json::{Value,json};
use std::{collections::BTreeMap,sync::{Arc,Mutex}};
use tauri::Manager;
const ID:&str="mono.settings-host-service";
const SERVICE:&str=ID;
struct Registration { declaration:model::Declaration, owner:Access }
type Registrations=Mutex<BTreeMap<String,Registration>>;
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Settings service unavailable")}
fn business(error:impl ToString)->HostError{HostError::new(ErrorCode::ServiceUnavailable,error.to_string())}
pub(crate) fn defaults()->Value{builtins::defaults()}
pub(crate) fn merge_settings(target:&mut Value,patch:&Value){model::merge(target,patch);}
fn namespace(params:&Value)->Result<&str>{params["namespace"].as_str().filter(|name|(super::manifest::valid_name(name) || records::get(name).is_some())).ok_or_else(||HostError::invalid("Invalid settings namespace"))}
fn owner(context:&CallContext<'_>,namespace:&str)->Result<()>{let plugin=&context.access.consumer_binding.plugin_id;if namespace!=plugin && !namespace.starts_with(&format!("{plugin}.")){return Err(HostError::new(ErrorCode::PermissionDenied,"Only the owning plugin can declare settings"));}Ok(())}
fn owns_settings(plugin: &str, namespace: &str) -> bool {
    namespace == plugin || namespace.strip_prefix(plugin).is_some_and(|suffix| suffix.starts_with('.'))
        || matches!((plugin, namespace),
            ("mono.downloads-manager", "mono.download-service")
            | ("mono.local-lyrics-ui", "mono.local-lyrics-service"))
}

#[test]
fn renamed_frontend_plugins_own_only_their_existing_settings() {
    assert!(owns_settings("mono.downloads-manager", "mono.download-service"));
    assert!(owns_settings("mono.local-lyrics-ui", "mono.local-lyrics-service"));
    assert!(!owns_settings("mono.downloads-manager", "mono.local-lyrics-service"));
    assert!(!owns_settings("mono.local-lyrics-ui", "mono.local-lyrics-service.other"));
}
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl super::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 let spec:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/settings-remote.json")).expect("compiled settings contract");
 let names=[("register","settings.write"),("unregister","settings.write"),("read","settings.read"),("update","settings.write"),("reset","settings.write")];
 let state=Arc::new(Registrations::new(BTreeMap::new()));
 let methods:Methods=[(SERVICE.into(),names.iter().map(|(name,_)|{
  let app=app.clone();
  let state=state.clone();
  let name=*name;
  let method:super::remote::native::Method=Arc::new(move|params,context|{
   dispatch(&app,&state,name,&params,context).inspect_err(|error|{
    eprintln!(
     "[settings] request failed plugin={} method={} namespace={} code={:?}",
     context.access.consumer_binding.plugin_id, name, namespace(&params).unwrap_or("<invalid>"), error.code,
    );
   })
  });
  (name.into(),method)
 }).collect())].into();
 let policies:Policies=[(SERVICE.into(),names.iter().map(|(name,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into();
 let contracts=vec![spec];
 let events:Policies=[(SERVICE.into(),[("changed".into(),vec!["services.subscribe".into(),"settings.read".into()])].into())].into();
 super::remote::builtin::mount(db,life,registry,include_bytes!("manifest.json"),&json!(contracts),&policies,&events,methods)
}
fn dispatch(app:&tauri::AppHandle,state:&Registrations,method:&str,params:&Value,context:&CallContext<'_>)->Result<Value>{
 context.check()?;let namespace=namespace(params)?;
 let mut registrations=state.lock().map_err(|_|unavailable())?;
 registrations.retain(|_,entry|entry.owner.check().is_ok());
 if method=="register" {
  owner(context,namespace)?;
  if builtins::declaration(namespace).is_some() || registrations.contains_key(namespace){return Err(HostError::new(ErrorCode::Conflict,"Settings namespace already declared"));}
  let declaration=model::Declaration::new(params["defaults"].clone(),&params["schema"])?;
  // Validate saved data before accepting a declaration, without changing it.
  declaration.read(crate::plugin_host::storage::application::store::read_value(app,&format!("settings.namespace.{namespace}")).map_err(business)?)?;
  context.check()?;registrations.insert(namespace.into(),Registration{declaration,owner:context.access.clone()});return Ok(Value::Null);
 }
 if method=="unregister" {
  owner(context,namespace)?;
  if let Some(entry)=registrations.get(namespace){if entry.owner.consumer_binding.instance_id!=context.access.consumer_binding.instance_id || entry.owner.consumer_module!=context.access.consumer_module{return Err(HostError::new(ErrorCode::PermissionDenied,"Settings declaration belongs to another instance"));}}
  registrations.remove(namespace);return Ok(Value::Null);
 }
 let own=owns_settings(&context.access.consumer_binding.plugin_id,namespace);
 let permission=if method=="read"{"settings.shared.read"}else{"settings.shared.write"};
 if !own {
  let host=app.state::<super::commands::HostState>();
  super::requests::authorized_all(&host.lifecycle,&context.access.consumer_binding,&[permission],||context.check())?;
 }
 let builtin=builtins::declaration(namespace);
 let declaration=builtin.clone().or_else(||registrations.get(namespace).map(|r|r.declaration.clone())).ok_or_else(||HostError::new(ErrorCode::NotFound,"Settings namespace is not declared"))?;
 let value=if builtins::fields().contains_key(namespace){
  let keys=builtins::fields()[namespace].as_array().cloned().ok_or_else(unavailable)?;
  if method=="read"{builtins::select(&crate::plugin_host::settings_remote::persistence::read(app).map_err(business)?.unwrap_or(Value::Null),&keys)}else{
   let patch=if method=="reset"{declaration.defaults.clone()}else{params["patch"].clone()};
   declaration.update(declaration.defaults.clone(),&patch)?;
   context.check()?;
   let normalized=crate::plugin_host::settings_remote::persistence::settings_patch(app,&patch).map_err(business)?;
   builtins::select(&normalized,&keys)
  }
 }else if let Some(record)=records::get(namespace){
  if method=="read"{record.read(crate::plugin_host::storage::application::store::read_value(app,&record.key).map_err(business)?)?}else{
   let (value,did_change)=crate::plugin_host::storage::application::store::update_values(app,|values|{
    context.check().map_err(|e|e.message)?;
    let previous=record.read(values.get(&record.key).cloned()).map_err(|e|e.message)?;
    let next=if method=="reset"{record.declaration.defaults.clone()}else{record.declaration.update(previous.clone(),&params["patch"]).map_err(|e|e.message)?};
    if method=="reset"{values.remove(&record.key);}else{values.insert(record.key.clone(),record.stored(&next).map_err(|e|e.message)?);}
    Ok((next.clone(),previous!=next))
   }).map_err(business)?;
   if did_change{changed(app,namespace);}value
  }
 }else{
  let key=format!("settings.namespace.{namespace}");
  if method=="read"{declaration.read(crate::plugin_host::storage::application::store::read_value(app,&key).map_err(business)?)?}else{
   let (value,did_change)=crate::plugin_host::storage::application::store::update_values(app,|values|{
    context.check().map_err(|e|e.message)?;
    let current=declaration.read(values.get(&key).cloned()).map_err(|e|e.message)?;
    let next=if method=="reset"{declaration.defaults.clone()}else{declaration.update(current.clone(),&params["patch"]).map_err(|e|e.message)?};
    let did_change=current!=next;values.insert(key.clone(),next.clone());Ok((next,did_change))
   }).map_err(business)?;
   if did_change{changed(app,namespace);}value
  }
 };
 context.check()?;Ok(value)
}
fn changed(app:&tauri::AppHandle,namespace:&str){
 let Some(host)=app.try_state::<super::commands::HostState>()else{return;};
 if let Ok(mut registry)=host.remote_services.lock(){if let Err(error)=registry.emit_rust(ID,SERVICE,"changed",&json!({"namespace":namespace})){eprintln!("[settings] change event failed: {}",error.message);}};
}
pub(crate) fn saved(app:&tauri::AppHandle,previous:Option<&Value>,current:Option<&Value>){
 let previous=crate::plugin_host::settings_remote::normalize::normalize(previous.cloned().unwrap_or(Value::Null));let current=crate::plugin_host::settings_remote::normalize::normalize(current.cloned().unwrap_or(Value::Null));
 for(namespace,keys)in builtins::fields(){let Some(keys)=keys.as_array()else{continue;};let next=builtins::select(&current,keys);if next!=builtins::select(&previous,keys){changed(app,&namespace);}}
}
pub(crate) fn ensure(app:&tauri::AppHandle,db:&impl super::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 if super::repository::get(db,ID)?.is_some_and(|p|p.desired==crate::models::plugin_host::DesiredState::Disabled){return Err(HostError::new(ErrorCode::PluginDisabled,"Settings service disabled"));}
 if let Some(binding)=registry.rust_provider_binding(ID,SERVICE){if life.authorize(&binding.plugin_id,&binding.instance_id,None).is_ok(){return Ok(binding);}}
 mount(app,db,life,registry)
}
