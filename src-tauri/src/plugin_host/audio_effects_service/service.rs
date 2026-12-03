use tauri::Manager;
use crate::plugin_host::playback_remote::audio::AudioWorkerState;
use crate::workers::protocol::WorkerRequest;
use crate::workers::protocol::WorkerMessage;
use crate::plugin_host::mono_audio_effects::equalizer::Settings;


pub(crate) fn suspend(app:&tauri::AppHandle)->Result<(),String>{
    let request=WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:"audio.extension.mono.settings".into(),payload:serde_json::to_value(Settings::default()).map_err(|e|e.to_string())?};
    match app.state::<AudioWorkerState>().request(&request)? {
        WorkerMessage::Response{ok:true,..}=>Ok(()),_=>Err("Audio worker did not bypass effects".into())
    }
}


pub(crate) fn read(app:&tauri::AppHandle)->Result<Settings,String>{
    crate::plugin_host::storage::application::store::read_value(app,"audio.equalizer").map_err(|e|e.to_string())?
        .map(serde_json::from_value).transpose().map_err(|e|e.to_string()).map(Option::unwrap_or_default)
}
pub(crate) fn activate(app:&tauri::AppHandle)->Result<Settings,String>{
    let value=read(app)?;
    apply(app,&value)?;
    Ok(value)
}
fn apply(app:&tauri::AppHandle,value:&Settings)->Result<(),String>{
    if value.gains.iter().any(|g| !g.is_finite() || g.abs()>12.){return Err("Invalid equalizer gain".into());}
    value.effects.validate()?;
    let request=WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:"audio.extension.mono.settings".into(),payload:serde_json::to_value(value).map_err(|e|e.to_string())?};
    match app.state::<AudioWorkerState>().request(&request)? {
        WorkerMessage::Response{ok:true,..}=>Ok(()),_=>Err("Audio worker rejected equalizer settings".into())
    }
}
pub(crate) fn update(app:&tauri::AppHandle,value:Settings)->Result<Settings,String>{
    apply(app,&value)?;
    crate::plugin_host::storage::application::store::update_values(app,|values| {values.insert("audio.equalizer".into(),serde_json::to_value(&value).map_err(|e|e.to_string())?);Ok(())})?;
    Ok(value)
}
