pub(crate) mod wallpaper_engine;
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use serde_json::{Value,json};
use tauri::Manager;
const ID:&str="mono.wallpaper-engine-host-service";
const SERVICE:&str=ID;

fn can_open_web_preview(consumer: &str) -> bool {
    matches!(consumer, "mono.settings-interface-ui" | "mono.settings-lyrics-ui")
}

#[cfg(test)]
mod tests {
    #[test]
    fn wallpaper_web_preview_only_allows_the_two_wallpaper_library_consumers() {
        assert!(super::can_open_web_preview("mono.settings-interface-ui"));
        assert!(super::can_open_web_preview("mono.settings-lyrics-ui"));
        assert!(!super::can_open_web_preview("mono.lyrics-page-ui"));
        assert!(!super::can_open_web_preview("org.external.wallpaper"));
    }
}
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 let spec:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/wallpaper-remote.json")).expect("compiled business contract");
 let names=&[("listWallpaperEngineProjects","wallpaper.read"),("openWallpaperEngineWebPreview","wallpaper.read"),("startWallpaperEngineWebBackground","wallpaper.read"),("stopWallpaperEngineWebBackground","wallpaper.read"),("startWallpaperEngineScene","wallpaper.control"),("getWallpaperEngineSceneStatus","wallpaper.read"),("stopWallpaperEngineScene","wallpaper.control")];
 let policies:Policies=[(SERVICE.into(),names.iter().map(|(name,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into();
 let implementations:Methods=[(SERVICE.into(),names.iter().map(|(name,_)|{let app=app.clone();let name=*name;let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{context.check()?;
 if name=="openWallpaperEngineWebPreview" && !can_open_web_preview(&context.access.consumer_binding.plugin_id) {
  return Err(HostError::new(ErrorCode::PermissionDenied,"Only the built-in wallpaper library can open a Web preview"));
 }
 if matches!(name,"startWallpaperEngineWebBackground"|"stopWallpaperEngineWebBackground") {
  if context.access.consumer_binding.plugin_id!="mono.lyrics-page-ui" {
   return Err(HostError::new(ErrorCode::PermissionDenied,"Only the built-in lyrics page can use a Web wallpaper"));
  }
  #[cfg(windows)]
  {
   if name=="startWallpaperEngineWebBackground" {
    let project_id: String=decode(&params["projectId"])?;
    let manual_root: Option<String>=decode(&params["manualRoot"])?;
    let result=wallpaper_engine::embedded_web::start(&app,&project_id,manual_root,context.access).map_err(business)?;
    if let Err(error)=context.check() {
     if let Some(id)=result["sessionId"].as_str() { let _=wallpaper_engine::embedded_web::stop(&app,id,context.access); }
     return Err(error);
    }
    return Ok(result);
   }
   let id: String=decode(&params["sessionId"])?;
   wallpaper_engine::embedded_web::stop(&app,&id,context.access).map_err(business)?;
   return Ok(json!({}));
  }
  #[cfg(not(windows))]
  return Err(HostError::new(ErrorCode::Unsupported,"Web wallpaper background requires Mono for Windows"));
 }
 let mut value=dispatch(&app,name,&params)?;
 if value.get("sessionId").is_some(){
  let id=value["sessionId"].as_str().unwrap_or("");
  #[cfg(any(target_os="windows",target_os="android"))]let prefix="http://wallpaper-frame.localhost";
  #[cfg(not(any(target_os="windows",target_os="android")))]let prefix="wallpaper-frame://localhost";
  let url=if value["active"]==true{format!("{prefix}/{id}")}else{String::new()};
  value["frameUrl"]=Value::String(url);
 }context.check()?;Ok(value)});(name.into(),method)}).collect())].into();
 super::remote::builtin::mount(db,life,registry,include_bytes!("manifest.json"),&json!([spec]),&policies,&Policies::new(),implementations)
}
fn decode<T:serde::de::DeserializeOwned>(value:&Value)->Result<T>{serde_json::from_value(value.clone()).map_err(|_|HostError::invalid("Invalid business request"))}
fn encode<T:serde::Serialize>(value:T)->Result<Value>{serde_json::to_value(value).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode response"))}
fn business(error:String)->HostError{HostError::new(ErrorCode::ServiceUnavailable,error)}
fn dispatch(app:&tauri::AppHandle,method:&str,params:&Value)->Result<Value>{match method{
        "listWallpaperEngineProjects"=>encode(crate::plugin_host::wallpaper_remote::wallpaper_engine::wallpaper_engine_list_projects(app.state(),decode(&params["manualRoot"])?).map_err(business)?),
        "openWallpaperEngineWebPreview"=>{
            #[cfg(windows)]
            {
                let project_id: String=decode(&params["projectId"])?;
                wallpaper_engine::web_preview::open(app,&project_id).map_err(business)?;
                Ok(json!({}))
            }
            #[cfg(not(windows))]
            { Err(business("Interactive preview requires Mono for Windows".into())) }
        },
        "startWallpaperEngineScene"=>{
            let window=app.get_webview_window("main").ok_or_else(||business("Main window unavailable".into()))?;
            encode(tauri::async_runtime::block_on(crate::plugin_host::wallpaper_remote::wallpaper_engine::wallpaper_engine_start_scene(window.as_ref().window().clone(),app.state(),decode(&params["projectId"])?)).map_err(business)?)
        },
        "getWallpaperEngineSceneStatus"=>encode(crate::plugin_host::wallpaper_remote::wallpaper_engine::wallpaper_engine_scene_status(app.state()).map_err(business)?),
        "stopWallpaperEngineScene"=>encode(tauri::async_runtime::block_on(crate::plugin_host::wallpaper_remote::wallpaper_engine::wallpaper_engine_stop_scene(app.state(),decode(&params["sessionId"])?)).map_err(business)?),
 _=>Err(HostError::new(ErrorCode::NotFound,"Unknown business method")),
}}
pub(crate) fn ensure(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{if let Some(binding)=registry.rust_provider_binding(ID,SERVICE){if life.authorize(&binding.plugin_id,&binding.instance_id,None).is_ok(){return Ok(binding);}}mount(app,db,life,registry)}
