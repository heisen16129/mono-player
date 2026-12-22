use crate::models::plugin_host::{Result,HostError,ErrorCode};
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use serde_json::{Value,json};
use tauri::Manager;
const SERVICE:&str="mono.audio-effects-host-service";
const KEY:&str="audio.effectsHost";
pub(crate) mod worker;
mod state;
mod stem_mix;
use state::{State,Preferences,Registration};
fn unavailable(error:impl ToString)->HostError{HostError::new(ErrorCode::ServiceUnavailable,error.to_string())}
fn apply(app:&tauri::AppHandle,state:&State)->Result<()>{
    let request=crate::workers::protocol::WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:"audio.extension.host".into(),payload:json!({"processorId":state.target()})};
    match app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>().request(&request).map_err(unavailable)? {
        crate::workers::protocol::WorkerMessage::Response{ok:true,..}=>Ok(()),_=>Err(unavailable("Audio host switch failed"))
    }
}
fn changed(app:&tauri::AppHandle){
    let Some(host)=app.try_state::<super::commands::HostState>()else{return;};
    if let Ok(mut registry)=host.remote_services.lock(){let _=registry.emit_latest_rust(SERVICE,SERVICE,"changed",&Value::Null);};
}
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl super::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
    let spec:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/audio-effects-host-remote.json")).expect("compiled audio host contract");
    let preferences=crate::plugin_host::storage::application::store::read_value(app,KEY).map_err(unavailable)?.map(serde_json::from_value::<Preferences>).transpose().map_err(unavailable)?.unwrap_or_default();
    let state=std::sync::Arc::new(std::sync::Mutex::new(State{preferences,..Default::default()}));
    let names=&[("listProcessors","playback.read"),("unregisterProcessor","audio.process"),("getState","playback.read"),("activate","playback.control"),("suspend","playback.control"),("selectProcessor","playback.control"),("setEnabled","playback.control"),("registerProcessor","audio.process")];
    let policies:Policies=[(SERVICE.into(),names.iter().chain(stem_mix::METHODS.iter()).map(|(name,permission)|{
        let mut grants=vec!["services.call".into(),(*permission).into()];
        if matches!(*name,"loadStemMix"|"setStemGains"|"clearStemMix"){grants.push("audio.process".into());}
        ((*name).into(),grants)
    }).collect())].into();
    let mixer=std::sync::Arc::new(std::sync::Mutex::new(stem_mix::State::default()));
    let mut implementations:Methods=[(SERVICE.into(),names.iter().map(|(name,_)|{
        let app=app.clone();let name=*name;let state=state.clone();
        let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{
            let mut state=state.lock().map_err(unavailable)?;context.check()?;
            if name=="getState"{return Ok(state.snapshot());}
            if name=="listProcessors"{return Ok(state.snapshot()["processors"].clone());}
            let caller=context.access.consumer_binding.plugin_id.as_str();
            if matches!(name,"activate"|"suspend")&&caller!="mono.audio-effects-host"{return Err(HostError::new(ErrorCode::PermissionDenied,"Only the audio host can attach its endpoint"));}
            let previous=state.clone();
            match name {
                "activate"=>state.owner=Some(context.access.clone()),
                "suspend"=>state.owner=None,
                "registerProcessor"=>{
                    let label=params["name"].as_str().map(str::trim).filter(|name|!name.is_empty()&&name.chars().count()<=60).ok_or_else(||HostError::invalid("Processor name required"))?;
                    let request=crate::workers::protocol::WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:"audio.extension.admit".into(),payload:json!({"processorId":caller})};
                    if !matches!(app.state::<crate::plugin_host::playback_remote::audio::AudioWorkerState>().request(&request).map_err(unavailable)?,crate::workers::protocol::WorkerMessage::Response{ok:true,..}){return Err(HostError::new(ErrorCode::Unsupported,"Processor implementation is not installed"));}
                    state.processors.insert(caller.into(),Registration{name:label.into(),access:context.access.clone()});
                    state.preferences.selected_id=Some(caller.into());
                    state.preferences.enabled=true;
                },
                "unregisterProcessor"=>{
                    if state.processors.get(caller).is_some_and(|entry|entry.access.consumer_binding.instance_id!=context.access.consumer_binding.instance_id){return Err(HostError::new(ErrorCode::PermissionDenied,"Processor belongs to another activation"));}
                    state.processors.remove(caller);
                },
                "selectProcessor"=>{
                    let id=params["id"].as_str().ok_or_else(||HostError::invalid("Processor ID required"))?;
                    state.select(id).map_err(HostError::invalid)?;
                },
                "setEnabled"=>state.preferences.enabled=params["enabled"].as_bool().ok_or_else(||HostError::invalid("Enabled switch required"))?,
                _=>return Err(HostError::invalid("Unknown audio host operation")),
            }
            if let Err(error)=apply(&app,&state){*state=previous;let _=apply(&app,&state);return Err(error);}
            if matches!(name,"selectProcessor"|"setEnabled") {
                if let Err(error)=crate::plugin_host::storage::application::store::update_values(&app,|values|{values.insert(KEY.into(),serde_json::to_value(&state.preferences).map_err(|e|e.to_string())?);Ok(())}){
                    *state=previous;let _=apply(&app,&state);return Err(unavailable(error));
                }
            }
            context.check()?;let snapshot=state.snapshot();drop(state);changed(&app);
            if matches!(name,"activate"|"suspend"|"registerProcessor"|"unregisterProcessor"){Ok(Value::Null)}else{Ok(snapshot)}
        });(name.into(),method)
    }).collect())].into();
    for (name, _) in stem_mix::METHODS {
        let app=app.clone();
        let mixer=mixer.clone();
        let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|
            mixer.lock().map_err(unavailable)?.call(&app,name,params,context));
        implementations.get_mut(SERVICE).expect("audio effects service").insert(name.into(),method);
    }
    let events:Policies=[(SERVICE.into(),[("changed".into(),vec!["services.subscribe".into(),"playback.read".into()])].into())].into();
    let binding=super::remote::builtin::mount(db,life,registry,include_bytes!("package.json"),&json!([spec]),&policies,&events,implementations)?;
    let lease=life.snapshot().into_iter().find(|instance|instance.instance_id==binding.instance_id).expect("mounted provider").lease();
    let monitor_app=app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            let state=state.clone();let app=monitor_app.clone();let mixer=mixer.clone();
            let _=tauri::async_runtime::spawn_blocking(move || {
                // A long cache load must not delay the rest of the audio extension monitor.
                if let Ok(mut mixer)=mixer.try_lock(){let _=mixer.retire_revoked(&app);}
                let Ok(mut state)=state.lock()else{return;};
                let revoked=state.owner.as_ref().is_some_and(|access|access.check().is_err())||state.processors.values().any(|entry|entry.access.check().is_err());
                if revoked {
                    // Retry failed bypasses without discarding the revoked registration.
                    if apply(&app,&state).is_err(){return;}
                    if state.owner.as_ref().is_some_and(|access|access.check().is_err()){state.owner=None;}
                    let selected=state.preferences.selected_id.clone();
                    if selected.as_ref().is_some_and(|id|state.processors.get(id).is_some_and(|entry|entry.access.check().is_err())){state.preferences.selected_id=None;}
                    state.processors.retain(|_,entry|entry.access.check().is_ok());
                    drop(state);changed(&app);
                }
            }).await;
            if !lease.upgrade().is_some_and(|lease|lease.load(std::sync::atomic::Ordering::Acquire)){break;}
        }
    });
    Ok(binding)
}





















