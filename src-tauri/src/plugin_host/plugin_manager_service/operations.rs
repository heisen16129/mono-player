use crate::models::{plugin_host::{ErrorCode,HostError,Result,Runtime},sqlite_domain::{PackageKey,PackageAuthorization}};
use crate::plugin_host::{self as host,commands::HostState,remote::native::CallContext,storage::{domain::config,sqlite::Control}};
use serde_json::{Value,json};
use tauri::Manager;

fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage unavailable")}
fn encode(value:impl serde::Serialize)->Result<Value>{serde_json::to_value(value).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode plugin result"))}
fn text(params:&Value,key:&str)->Result<String>{params[key].as_str().map(str::to_owned).ok_or_else(||HostError::invalid(format!("Missing {key}")))}

pub(super) fn call(app:&tauri::AppHandle,method:&str,params:Value,context:&CallContext<'_>)->Result<Value>{
 context.check()?;
 let state=app.state::<HostState>();
 // These operations previously belonged to the trusted application window.
 // A generic services.call grant must not let an external plugin administer packages.
 {
  let catalog=state.catalog.lock().map_err(|_|unavailable())?;
  let consumer=host::repository::get(catalog.as_ref().ok_or_else(unavailable)?,&context.access.consumer_binding.plugin_id)?.ok_or_else(unavailable)?;
  let own_page=consumer.manifest.modules.iter().any(|module|module.id==context.access.consumer_module && module.runtime==Runtime::IsolatedWeb);
  if !allows(consumer.trust,own_page,&context.access.consumer_binding,method,&params){return Err(HostError::new(ErrorCode::PermissionDenied,"Plugin administration is not authorized"));}
 }
 let control=Control::new(context.deadline);
 let result=match method {
  "ownRuntime"=>{
   let binding=&context.access.consumer_binding;
   let instance=state.lifecycle.lock().map_err(|_|unavailable())?.snapshot().into_iter().find(|instance|instance.host_owned && instance.plugin_id==binding.plugin_id && instance.revision==binding.revision);
   json!({"pluginId":binding.plugin_id,"revision":binding.revision,"instance":instance})
  },
  "readProfile"|"listProfiles"|"createProfile"|"selectProfile"|"watchProfile"=>super::profiles::call(app,method,&params)?,
  "listPackages"=>encode(host::catalog_management::list(&state)?)?,
  "listInstances"=>encode(state.lifecycle.lock().map_err(|_|unavailable())?.snapshot())?,
  "getConfig"=>encode(config::read(state.domains.as_ref().ok_or_else(unavailable)?,crate::models::plugin_host::config::ConfigKey{id:text(&params,"pluginId")?,package_revision:text(&params,"packageRevision")?},&control)?)?,
  "saveConfig"=>{
   let id=text(&params,"pluginId")?;
   let saved=config::save(state.domains.as_ref().ok_or_else(unavailable)?,crate::models::plugin_host::config::ConfigWrite{key:crate::models::plugin_host::config::ConfigKey{id:id.clone(),package_revision:text(&params,"packageRevision")?},revision:params["revision"].as_u64().ok_or_else(||HostError::invalid("Invalid config revision"))?,value:params["value"].clone()},&control)?;
   super::emit(app,"configChanged",Value::String(id));
   encode(saved)?
  },
  "install"=>{
   let root=state.packages_root.as_ref().ok_or_else(unavailable)?;
   let _gate=state.catalog.lock().map_err(|_|unavailable())?;
   encode(host::installer::install(state.domains.as_ref().ok_or_else(unavailable)?,root,std::path::Path::new(&text(&params,"path")?),&state)?)?
  },
  "authorize"=>{
   let permissions=serde_json::from_value(params["permissions"].clone()).map_err(|_|HostError::invalid("Invalid permissions"))?;
   host::catalog_management::authorize(&state,PackageAuthorization{key:PackageKey{id:text(&params,"pluginId")?,revision:text(&params,"revision")?},grants:permissions})?;Value::Null
  },
  "disable"=>{
   let id=text(&params,"pluginId")?;let revision=text(&params,"revision")?;
   host::desktop_wallpaper::close_for(app,&id,&revision)?;
   host::catalog_management::disable(&state,PackageKey{id,revision})?;Value::Null
  },
  "uninstall"=>{
   let id=text(&params,"pluginId")?;let revision=text(&params,"revision")?;
   host::desktop_wallpaper::close_for(app,&id,&revision)?;
   let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;
   host::host_js::retire(&state,&mut life,&id,&revision)?;
   encode(host::uninstaller::uninstall(state.domains.as_ref().ok_or_else(unavailable)?,state.packages_root.as_deref().ok_or_else(unavailable)?,&id,&revision,&life.snapshot())?)?
  },
  "wallpaper"=>{
   let window=app.get_webview_window("main").ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Desktop window unavailable"))?;
   host::desktop_wallpaper::change_wallpaper(window,text(&params,"pluginId")?,text(&params,"revision")?,text(&params,"action")?,params["monitor"].as_u64().map(|value|value as usize))?
  },
  "startBackground"=>{
   let id=text(&params,"pluginId")?;let revision=text(&params,"revision")?;
   let domains=state.domains.as_ref().ok_or_else(unavailable)?;
   let package=host::storage::domain::package_catalog::get_wait(domains,&id,&control)?.ok_or_else(unavailable)?;
   let binding=if package.manifest.modules.iter().any(|module|module.runtime==Runtime::Node){
    let packages=state.packages_root.as_ref().ok_or_else(unavailable)?;
    let cache=app.path().app_cache_dir().map_err(|_|unavailable())?;
    let assets=host::node::assets::Assets::for_app(app)?;
    host::profile::background_selection::update(app,&state,&id,&revision,true,||host::background::start_node(&state,packages,&cache.join("plugin-node-programs"),&assets,&id,&revision,context.deadline),|binding|{let _=host::background::stop(&state,&binding.plugin_id,&binding.instance_id,&binding.revision);})?
   }else{return Err(HostError::new(ErrorCode::Unsupported,"Only Node plugins can run in the background"));};
   json!({"pluginId":binding.plugin_id,"instanceId":binding.instance_id,"revision":binding.revision})
  },
  "stopBackground"=>{
   let id=text(&params,"pluginId")?;let revision=text(&params,"revision")?;let instance=text(&params,"instanceId")?;
   let package=host::storage::domain::package_catalog::get_wait(state.domains.as_ref().ok_or_else(unavailable)?,&id,&control)?;
   let node=package.is_some_and(|package|package.manifest.modules.iter().any(|module|module.runtime==Runtime::Node));
   if !node{return Err(HostError::new(ErrorCode::Unsupported,"Only Node plugins can run in the background"));}
   let stopped=host::profile::background_selection::update(app,&state,&id,&revision,false,||host::background::stop(&state,&id,&instance,&revision),|_|{})?;
   json!(stopped)
  },
  _=>return Err(HostError::invalid("Unknown plugin management method")),
 };
 if !matches!(method,"ownRuntime"|"listPackages"|"listInstances"|"getConfig"|"readProfile"|"listProfiles"|"watchProfile"){host::runtime_entries::changed(app);}
 context.check()?;Ok(result)
}

fn allows(trust:host::manifest::Trust,own_page:bool,binding:&host::gateway::Binding,method:&str,params:&Value)->bool{
 if trust==host::manifest::Trust::Builtin{return true;}
 own_page && (method=="ownRuntime" || (matches!(method,"startBackground"|"stopBackground")
  && params["pluginId"]==binding.plugin_id && params["revision"]==binding.revision))
}













