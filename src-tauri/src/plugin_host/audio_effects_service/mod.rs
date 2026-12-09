pub(crate) mod service;
use crate::models::plugin_host::{Result,HostError,ErrorCode};
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use serde_json::{Value,json};
const SERVICE:&str="mono.audio-effects-control-host-service";
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl super::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
    let spec:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/audio-effects-remote.json")).expect("compiled audio effects contract");
    let names=&[("read","playback.read"),("update","playback.control"),("activate","playback.control"),("suspend","playback.control")];
    let policies:Policies=[(SERVICE.into(),names.iter().map(|(name,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into();
    // The host revokes consumer authorization before frontend cleanup runs.
    // Keep the processing owner here so revocation also bypasses native DSP.
    let owner=std::sync::Arc::new(std::sync::Mutex::new(None::<super::remote::access::Access>));
    let implementations:Methods=[(SERVICE.into(),names.iter().map(|(name,_)|{
        let app=app.clone();let name=*name;let owner=owner.clone();
        let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{
            let mut owner=owner.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Audio effects owner lock failed"))?;
            context.check()?;
            if matches!(name,"activate"|"update") {*owner=Some(context.access.clone());}
            let result=match name {
                "read"=>crate::plugin_host::audio_effects_service::service::read(&app),
                "activate"=>crate::plugin_host::audio_effects_service::service::activate(&app),
                "update"=>crate::plugin_host::audio_effects_service::service::update(&app,serde_json::from_value(params).map_err(|e|HostError::invalid(e.to_string()))?),
                _=>{crate::plugin_host::audio_effects_service::service::suspend(&app).map_err(|e|HostError::new(ErrorCode::ServiceUnavailable,e))?;*owner=None;return Ok(Value::Null);}
            }.map_err(|e|HostError::new(ErrorCode::ServiceUnavailable,e))?;
            context.check()?;
            serde_json::to_value(result).map_err(|e|HostError::new(ErrorCode::Internal,e.to_string()))
        });(name.into(),method)
    }).collect())].into();
    let binding=super::remote::builtin::mount(db,life,registry,include_bytes!("manifest.json"),&json!([spec]),&policies,&Policies::new(),implementations)?;
    let lease=life.snapshot().into_iter().find(|instance|instance.instance_id==binding.instance_id).expect("mounted provider").lease();
    let monitor=owner.clone();let monitor_app=app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            let monitor=monitor.clone();let app=monitor_app.clone();
            let _=tauri::async_runtime::spawn_blocking(move || {
                let Ok(mut owner)=monitor.lock() else{return;};
                if owner.as_ref().is_some_and(|access|access.check().is_err()) {
                    match crate::plugin_host::audio_effects_service::service::suspend(&app) {
                        Ok(())=>*owner=None,
                        Err(error)=>eprintln!("[audio-effects] bypass failed: {error}"),
                    }
                }
            }).await;
            if !lease.upgrade().is_some_and(|lease|lease.load(std::sync::atomic::Ordering::Acquire)){break;}
        }
    });
    Ok(binding)
}






















