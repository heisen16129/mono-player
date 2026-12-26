
use crate::plugin_host::playback_remote::audio::AudioWorkerState;
use crate::workers::protocol::WorkerRequest;
use crate::workers::protocol::WorkerMessage;
use crate::plugin_host::mono_audio_effects::equalizer::Settings;


pub fn suspend(app:&crate::context::HostContext)->Result<(),String>{
    let request=WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:"audio.extension.mono.settings".into(),payload:serde_json::to_value(Settings::default()).map_err(|e|e.to_string())?};
    match app.state::<AudioWorkerState>().request(&request)? {
        WorkerMessage::Response{ok:true,..}=>Ok(()),_=>Err("Audio worker did not bypass effects".into())
    }
}


pub fn read(app:&crate::context::HostContext)->Result<Settings,String>{
    crate::plugin_host::storage::application::store::read_value(app,"audio.equalizer").map_err(|e|e.to_string())?
        .map(serde_json::from_value).transpose().map_err(|e|e.to_string()).map(Option::unwrap_or_default)
}
pub fn activate(app:&crate::context::HostContext)->Result<Settings,String>{
    let value=read(app)?;
    apply(app,&value)?;
    Ok(value)
}
fn apply(app:&crate::context::HostContext,value:&Settings)->Result<(),String>{
    if value.gains.iter().any(|g| !g.is_finite() || g.abs()>12.){return Err("Invalid equalizer gain".into());}
    value.effects.validate()?;
    let request=WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:"audio.extension.mono.settings".into(),payload:serde_json::to_value(value).map_err(|e|e.to_string())?};
    match app.state::<AudioWorkerState>().request(&request)? {
        WorkerMessage::Response{ok:true,..}=>Ok(()),_=>Err("Audio worker rejected equalizer settings".into())
    }
}
pub fn update(app:&crate::context::HostContext,value:Settings)->Result<Settings,String>{
    apply(app,&value)?;
    crate::plugin_host::storage::application::store::update_values(app,|values| {values.insert("audio.equalizer".into(),serde_json::to_value(&value).map_err(|e|e.to_string())?);Ok(())})?;
    Ok(value)
}
