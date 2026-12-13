use tauri::Manager;
use serde_json::json;

pub(super) fn restore(app:&tauri::AppHandle){
 let initialize=app.clone();
 tauri::async_runtime::spawn_blocking(move||{let result=(||->std::result::Result<(),String>{
 let saved=crate::plugin_host::settings_remote::persistence::read(&initialize).map_err(|e|e.to_string())?;
 let id=saved.as_ref().and_then(|v|v["audioOutputDeviceId"].as_str()).unwrap_or("");if id.is_empty(){return Ok(());}
 let audio=initialize.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>();
 let request=crate::workers::protocol::WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:crate::workers::protocol::methods::PLAYER_SET_OUTPUT_DEVICE.into(),payload:json!({"deviceId":id})};
 match audio.request(&request)?{crate::workers::protocol::WorkerMessage::Response{ok:true,..}=>audio.remember_output(Some(id.to_owned())),_=>Err("Saved output device could not be applied".into())}
 })();if let Err(error)=result{eprintln!("[audio-output] initialization failed: {error}");}});
}

pub(super) fn monitor(app:&tauri::AppHandle,binding:&crate::plugin_host::gateway::Binding){
 let monitor=app.clone();let identity=binding.clone();
 tauri::async_runtime::spawn(async move {
  let mut previous=String::new();
  loop {
   tokio::time::sleep(std::time::Duration::from_secs(2)).await;
   let state=monitor.state::<crate::plugin_host::commands::HostState>();
   if !state.lifecycle.lock().is_ok_and(|life|life.authorize(&identity.plugin_id,&identity.instance_id,None).is_ok()){break;}
   let app=monitor.clone();
   let result=tauri::async_runtime::spawn_blocking(move|| -> std::result::Result<String,String>{
    let devices=crate::plugin_host::audio_output_service::devices::list_output_devices_backend()?;
    let saved=crate::plugin_host::settings_remote::persistence::read(&app).map_err(|e|e.to_string())?;
    let selected=saved.as_ref().and_then(|v|v["audioOutputDeviceId"].as_str()).unwrap_or("");
    if !selected.is_empty() && !devices.iter().any(|device|serde_json::to_value(device).is_ok_and(|value|value["id"]==selected)){
     let audio=app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>();
     let request=crate::workers::protocol::WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:crate::workers::protocol::methods::PLAYER_SET_OUTPUT_DEVICE.into(),payload:json!({"deviceId":null})};
     if matches!(audio.request(&request)?,crate::workers::protocol::WorkerMessage::Response{ok:true,..}){
      audio.remember_output(None)?;
      crate::plugin_host::settings_remote::persistence::settings_patch(&app,&json!({"audioOutputDeviceId":""}))?;
      super::events::changed(&app);
      super::events::output_device_fallback(&app, selected);
     }
    }
    serde_json::to_string(&devices).map_err(|e|e.to_string())
   }).await;
   if let Ok(Ok(current))=result {if current!=previous {previous=current;super::events::changed(&monitor);}}
  }
 });
}
