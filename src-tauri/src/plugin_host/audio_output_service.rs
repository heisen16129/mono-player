use crate::models::plugin_host::{Result,HostError,ErrorCode};
use tauri::Manager;
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use serde_json::{Value,json};
const SERVICE:&str="mono.audio-output-service";
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 let initialize=app.clone();
 tauri::async_runtime::spawn_blocking(move||{let result=(||->std::result::Result<(),String>{
 let saved=crate::store::read_value(&initialize,crate::settings::KEY).map_err(|e|e.to_string())?;
 let id=saved.as_ref().and_then(|v|v["audioOutputDeviceId"].as_str()).unwrap_or("");if id.is_empty(){return Ok(());}
 let audio=initialize.state::<crate::workers::audio::AudioWorkerState>();
 let request=crate::workers::protocol::WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:crate::workers::protocol::methods::PLAYER_SET_OUTPUT_DEVICE.into(),payload:json!({"deviceId":id})};
 match audio.request(&request)?{crate::workers::protocol::WorkerMessage::Response{ok:true,..}=>audio.remember_output(Some(id.to_owned())),_=>Err("Saved output device could not be applied".into())}
 })();if let Err(error)=result{eprintln!("[audio-output] initialization failed: {error}");}});
 let spec:Value=serde_json::from_slice(include_bytes!("../../../packages/plugin-contracts/src/audio-output-remote.json")).expect("compiled business contract");
 let names=&[("listDevices","playback.read"),("getState","playback.read"),("selectDevice","playback.control")];
 let policies:Policies=[(SERVICE.into(),names.iter().map(|(name,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into();
 let implementations:Methods=[(SERVICE.into(),names.iter().map(|(name,_)|{let app=app.clone();let name=*name;let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{context.check()?;let business=match name{"listDevices"=>"playback.outputs","getState"=>"playback.state",_=>"playback.output"};let request=crate::models::plugin_host::Request{api_version:2,request_id:uuid::Uuid::new_v4().to_string(),method:business.into(),params};let mut value=crate::plugin_host_core::audio_output_remote(&app,&request,context)?;
 if name=="selectDevice" {app.state::<crate::workers::audio::AudioWorkerState>().remember_output(request.params["deviceId"].as_str().map(str::to_owned)).map_err(|e|HostError::new(ErrorCode::ServiceUnavailable,e))?;crate::store::settings_patch(&app,&json!({"audioOutputDeviceId":request.params["deviceId"].as_str().unwrap_or("")})).map_err(|e|HostError::new(ErrorCode::ServiceUnavailable,e))?;}
 if name=="selectDevice" {changed(&app);}
 if name=="getState" {let settings=crate::store::read_value(&app,crate::settings::KEY).map_err(|e|HostError::new(ErrorCode::ServiceUnavailable,e.to_string()))?;value["selectedDeviceId"]=settings.and_then(|v|v["audioOutputDeviceId"].as_str().map(str::to_owned)).unwrap_or_default().into();}context.check()?;Ok(value)});(name.into(),method)}).collect())].into();
 let events:Policies=[(SERVICE.into(),[("changed".into(),vec!["services.subscribe".into(),"playback.read".into()])].into())].into();
 let binding=super::remote::builtin::mount(db,life,registry,include_bytes!("audio_output_service/manifest.json"),&json!([spec]),&policies,&events,implementations)?;
 let monitor=app.clone();let identity=binding.clone();
 tauri::async_runtime::spawn(async move {
  let mut previous=String::new();
  loop {
   tokio::time::sleep(std::time::Duration::from_secs(2)).await;
   let state=monitor.state::<super::commands::HostState>();
   if !state.lifecycle.lock().is_ok_and(|life|life.authorize(&identity.plugin_id,&identity.instance_id,None).is_ok()){break;}
   let app=monitor.clone();
   let result=tauri::async_runtime::spawn_blocking(move|| -> std::result::Result<String,String>{
    let devices=crate::player::list_output_devices_backend()?;
    let saved=crate::store::read_value(&app,crate::settings::KEY).map_err(|e|e.to_string())?;
    let selected=saved.as_ref().and_then(|v|v["audioOutputDeviceId"].as_str()).unwrap_or("");
    if !selected.is_empty() && !devices.iter().any(|device|serde_json::to_value(device).is_ok_and(|value|value["id"]==selected)){
     let audio=app.state::<crate::workers::audio::AudioWorkerState>();
     let request=crate::workers::protocol::WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:crate::workers::protocol::methods::PLAYER_SET_OUTPUT_DEVICE.into(),payload:json!({"deviceId":null})};
     if matches!(audio.request(&request)?,crate::workers::protocol::WorkerMessage::Response{ok:true,..}){audio.remember_output(None)?;crate::store::settings_patch(&app,&json!({"audioOutputDeviceId":""}))?;changed(&app);}
    }
    serde_json::to_string(&devices).map_err(|e|e.to_string())
   }).await;
   if let Ok(Ok(current))=result {if current!=previous {previous=current;changed(&monitor);}}
  }
 });
 Ok(binding)
}

fn changed(app:&tauri::AppHandle){let Some(state)=app.try_state::<super::commands::HostState>()else{return;};if let Ok(mut registry)=state.remote_services.lock(){if registry.rust_provider_binding(SERVICE,SERVICE).is_some(){let _=registry.emit_latest_rust(SERVICE,SERVICE,"changed",&Value::Null);}};}
