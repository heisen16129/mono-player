use crate::models::{plugin_host::{ErrorCode,HostError,Result,Runtime},sqlite_domain::{PackageKey,PackageAuthorization}};
use crate::plugin_host::{self as host,commands::HostState,remote::native::CallContext,storage::{domain::config,sqlite::Control}};
use serde_json::{Value,json};
use tauri::Manager;

fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage unavailable")}
fn encode(value:impl serde::Serialize)->Result<Value>{serde_json::to_value(value).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode plugin result"))}
fn text(params:&Value,key:&str)->Result<String>{params[key].as_str().map(str::to_owned).ok_or_else(||HostError::invalid(format!("Missing {key}")))}
fn install_mode(params: &Value) -> host::installer::InstallMode<'_> {
 if params["prepare"].as_bool() == Some(true) { host::installer::InstallMode::Prepare }
 else { host::installer::InstallMode::Commit { expected_revision: params["expectedRevision"].as_str() } }
}

pub(super) fn call(app:&tauri::AppHandle,method:&str,params:Value,context:&CallContext<'_>)->Result<Value>{
 context.check()?;
 let state=app.state::<HostState>();
 if method=="isAvailable" {
  let result=super::availability::read(app,&state,&text(&params,"pluginId")?)?;
  context.check()?;return Ok(json!(result));
 }
 // These operations previously belonged to the trusted application window.
 // A generic services.call grant must not let an external plugin administer packages.
 {
  let catalog=state.catalog.lock().map_err(|_|unavailable())?;
  let consumer=host::repository::get(catalog.as_ref().ok_or_else(unavailable)?,&context.access.consumer_binding.plugin_id)?.ok_or_else(unavailable)?;
  let caller=&context.access.consumer_binding;
  let own_node=consumer.revision==caller.revision
   && consumer.manifest.modules.iter().any(|module|module.runtime==Runtime::Node)
   && consumer.manifest.modules.iter().any(|module|module.id==context.access.consumer_module && module.runtime==Runtime::Client);
  let own_operation=own_node && (method=="ownRuntime" ||
   (matches!(method,"startBackground"|"stopBackground") && params["pluginId"]==caller.plugin_id && params["revision"]==caller.revision));
  if consumer.trust!=host::manifest::Trust::Builtin && !own_operation {
   return Err(HostError::new(ErrorCode::PermissionDenied,"Plugin administration is not authorized"));
  }
 }
 let install_mode=install_mode(&params);
 if matches!(method,"readMarketCatalog"|"downloadMarketPackage"|"marketDownloadProgress"|"installMarketPackage") {
  if context.access.consumer_binding.plugin_id!=super::marketplace::PLUGIN_ID {return Err(HostError::new(ErrorCode::PermissionDenied,"Marketplace operation is not authorized"));}
  let desktop=state.lifecycle.lock().map_err(|_|unavailable())?.instance(&context.access.consumer_binding.instance_id)
      .is_some_and(|instance| instance.owner.is_none() && !instance.host_owned && !instance.desktop_window);
  if method=="readMarketCatalog" {
   let mut catalog=super::marketplace::list(params["refresh"].as_bool().unwrap_or(false),context)?;
   if desktop {
    if let Ok(folder)=app.path().download_dir() {super::marketplace::download::add_download_status(&mut catalog,&folder,context)?;}
   }
   return Ok(catalog);
  }
  if !desktop {
   return Err(HostError::new(ErrorCode::PermissionDenied,"Native marketplace package operations require the desktop app"));
  }
  if method=="marketDownloadProgress" {
   return encode(super::marketplace::download::progress(&context.access.consumer_binding.instance_id,&text(&params,"pluginId")?));
  }
  let folder=app.path().download_dir().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Downloads folder unavailable"))?;
  let id=text(&params,"pluginId")?;let version=text(&params,"version")?;let channel=text(&params,"channel")?;
  if method=="downloadMarketPackage" {
   let file=super::marketplace::download::save(&folder,&id,&version,&channel,context)?;
   return Ok(json!({"fileName":file}));
  }
  let bytes=super::marketplace::download::checked_bytes(&folder,&id,&version,&channel)?;
  context.check()?;
  let _node_change=state.node_runtime.changes.lock().map_err(|_|unavailable())?;
  let root=state.packages_root.as_ref().ok_or_else(unavailable)?;
  let installed={let _gate=state.catalog.lock().map_err(|_|unavailable())?;
   context.check()?;
   host::installer::install_bytes(state.domains.as_ref().ok_or_else(unavailable)?,root,bytes,&state,Some((&id,&version)),install_mode)?};
  if matches!(install_mode, host::installer::InstallMode::Prepare) { context.check()?; return encode(installed); }
  return finish_install(app,&state,installed,context);
 }
 let control=Control::new(context.deadline);
 // Serialize package changes with automatic startup; never launch a revision
 // between stopping its process and committing replacement metadata.
 let _node_change=if matches!(method,"install"|"authorize"|"disable"|"uninstall"|"startBackground"|"stopBackground"){
  Some(state.node_runtime.changes.lock().map_err(|_|unavailable())?)
 }else{None};
 let result=match method {
  "ownRuntime"=>{
   let caller=&context.access.consumer_binding;
   let instance=state.lifecycle.lock().map_err(|_|unavailable())?.snapshot().into_iter().find(|instance|
      instance.host_owned && instance.plugin_id==caller.plugin_id && instance.revision==caller.revision);
   json!({"pluginId":caller.plugin_id,"revision":caller.revision,"instance":instance})
  },
  "readProfile"|"listProfiles"|"selectProfile"|"watchProfile"=>super::profiles::call(app,method,&params)?,
  "listPackages"=>encode(host::catalog_management::list(&state)?)?,
  "listInstances"=>encode(state.lifecycle.lock().map_err(|_|unavailable())?.snapshot())?,
  "readReadme"=>{
   let id=text(&params,"pluginId")?;
   let revision=text(&params,"revision")?;
   let domains=state.domains.as_ref().ok_or_else(unavailable)?;
   let item=host::storage::domain::package_catalog::get_wait(domains,&id,&control)?;
   let readme=match (state.packages_root.as_deref(),item) {
    (Some(root),Some(item)) if item.revision==revision && item.trust!=host::manifest::Trust::Builtin =>
      super::readme::read(root,&id,&revision),
    _=>None,
   };
   encode(readme)?
  },
  "getConfig"=>encode(config::read(state.domains.as_ref().ok_or_else(unavailable)?,crate::models::plugin_host::config::ConfigKey{id:text(&params,"pluginId")?,package_revision:text(&params,"packageRevision")?},&control)?)?,
  "saveConfig"=>{
   let id=text(&params,"pluginId")?;
   let saved=config::save(state.domains.as_ref().ok_or_else(unavailable)?,crate::models::plugin_host::config::ConfigWrite{key:crate::models::plugin_host::config::ConfigKey{id:id.clone(),package_revision:text(&params,"packageRevision")?},revision:params["revision"].as_u64().ok_or_else(||HostError::invalid("Invalid config revision"))?,value:params["value"].clone()},&control)?;
   super::emit(app,"configChanged",Value::String(id));
   encode(saved)?
  },
  "install"=>{
   let root=state.packages_root.as_ref().ok_or_else(unavailable)?;
   let installed={let _gate=state.catalog.lock().map_err(|_|unavailable())?;
    host::installer::install(state.domains.as_ref().ok_or_else(unavailable)?,root,std::path::Path::new(&text(&params,"path")?),&state,install_mode)?};
   if matches!(install_mode, host::installer::InstallMode::Prepare) { context.check()?; return encode(installed); }
   finish_install(app,&state,installed,context)?
  },
  "authorize"=>{
   let permissions=serde_json::from_value(params["permissions"].clone()).map_err(|_|HostError::invalid("Invalid permissions"))?;
   let id=text(&params,"pluginId")?;let revision=text(&params,"revision")?;
   host::catalog_management::authorize(&state,PackageAuthorization{key:PackageKey{id:id.clone(),revision:revision.clone()},grants:permissions})?;
   super::emit(app,"catalogChanged",Value::Null);
   let started=host::node_runtime::automatic::start(app,&state,&id,&revision,context.deadline);
   host::third_party_startup::schedule(app,true);
   started?;Value::Null
  },
  "disable"=>{
   let id=text(&params,"pluginId")?;let revision=text(&params,"revision")?;
   host::wallpaper_backend::platform::close_for(app,&id,&revision)?;
   host::catalog_management::disable(&state,PackageKey{id,revision})?;Value::Null
  },
  "uninstall"=>{
   let id=text(&params,"pluginId")?;let revision=text(&params,"revision")?;
   host::wallpaper_backend::platform::close_for(app,&id,&revision)?;
   host::node_runtime::automatic::stop(&state,&id,&revision,context.deadline)?;
   let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;
   host::host_js::retire(&state,&mut life,&id,&revision)?;
   encode(host::uninstaller::uninstall(state.domains.as_ref().ok_or_else(unavailable)?,state.packages_root.as_deref().ok_or_else(unavailable)?,&id,&revision,&life.snapshot())?)?
  },
  "wallpaper"=>{
   let window=app.get_webview_window("main").ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Desktop window unavailable"))?;
   host::wallpaper_backend::platform::change_wallpaper(window,text(&params,"pluginId")?,text(&params,"revision")?,text(&params,"action")?,params["monitor"].as_u64().map(|value|value as usize))?
  },
  "startBackground"=>{
   let id=text(&params,"pluginId")?;let revision=text(&params,"revision")?;
   let domains=state.domains.as_ref().ok_or_else(unavailable)?;
   let package=host::storage::domain::package_catalog::get_wait(domains,&id,&control)?.ok_or_else(unavailable)?;
   let binding=if package.manifest.modules.iter().any(|module|module.runtime==Runtime::Node){
    host::node_runtime::automatic::start(app,&state,&id,&revision,context.deadline)?.ok_or_else(unavailable)?
   }else{return Err(HostError::new(ErrorCode::Unsupported,"Only Node plugins can run in the background"));};
   json!({"pluginId":binding.plugin_id,"instanceId":binding.instance_id,"revision":binding.revision})
  },
  "stopBackground"=>{
   let id=text(&params,"pluginId")?;let revision=text(&params,"revision")?;let instance=text(&params,"instanceId")?;
   let package=host::storage::domain::package_catalog::get_wait(state.domains.as_ref().ok_or_else(unavailable)?,&id,&control)?;
   let node=package.is_some_and(|package|package.manifest.modules.iter().any(|module|module.runtime==Runtime::Node));
   if !node{return Err(HostError::new(ErrorCode::Unsupported,"Only Node plugins can run in the background"));}
   let stopped=host::node_runtime::background::stop(&state,&id,&instance,&revision)?;
   json!(stopped)
  },
  _=>return Err(HostError::invalid("Unknown plugin management method")),
 };
 if matches!(method,"disable"|"uninstall"){
  super::emit(app,"catalogChanged",Value::Null);
  host::third_party_startup::schedule(app,true);
  host::sources_remote::notify_availability(app);
 }
 if !matches!(method,"ownRuntime"|"listPackages"|"listInstances"|"readReadme"|"getConfig"|"readProfile"|"listProfiles"|"watchProfile"){host::runtime_entries::changed(app);}
 context.check()?;Ok(result)
}

fn finish_install(app:&tauri::AppHandle,state:&HostState,installed:host::installer::InstalledPackage,context:&CallContext<'_>)->Result<Value>{
 super::emit(app,"catalogChanged",Value::Null);
 let started=host::node_runtime::automatic::start(app,state,&installed.plugin_id,&installed.revision,context.deadline);
 host::third_party_startup::schedule(app,true);
 started?;
 encode(installed)
}

