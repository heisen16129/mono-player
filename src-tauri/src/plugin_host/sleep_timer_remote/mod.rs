//! Explicit methods and status events for the compiled sleep timer.
pub(crate) mod sleep_timer;
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use crate::models::plugin_host::Result;
use serde_json::Value;
pub(crate) use super::remote::builtin::Backend;
pub(crate) const ID:&str="mono.sleep-timer-host-service";
pub(crate) const SERVICE:&str="mono.sleep-timer-host-service";
const MANIFEST:&[u8]=include_bytes!("manifest.json");
pub(crate) const METHODS:&[&str]=&["get","start","clear","pause","resume"];
fn contract()->Value{serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/sleep-timer-remote.json")).expect("compiled sleep timer contract")}
fn policies()->Policies{
    [(SERVICE.into(),METHODS.iter().map(|name|{
        let permission=if *name=="get"{"sleep-timer.read"}else{"sleep-timer.control"};
        ((*name).into(),vec!["services.call".into(),permission.into()])
    }).collect())].into()
}
fn event_policies()->Policies{[(SERVICE.into(),[("changed".into(),vec!["services.subscribe".into(),"sleep-timer.read".into()])].into())].into()}
pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,methods:Methods)->Result<Binding>{
    super::remote::builtin::mount(db,life,registry,MANIFEST,&serde_json::json!([contract()]),&policies(),&event_policies(),methods)
}
pub(crate) fn implementations(app:&tauri::AppHandle,backend:Backend)->Methods{
    [(SERVICE.into(),METHODS.iter().map(|name|{
        let app=app.clone();let name=*name;
        let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{
            context.check()?;
            let request=crate::models::plugin_host::Request{api_version:2,request_id:uuid::Uuid::new_v4().to_string(),method:name.into(),params};
            backend(&app,&request,context)
        });((*name).into(),method)
    }).collect())].into()
}
pub(crate) fn emit(app:&tauri::AppHandle,value:&Value){
    use tauri::Manager;
    let Some(host)=app.try_state::<super::commands::HostState>() else{return;};
    let binding=host.lifecycle.lock().ok().and_then(|life|life.snapshot().into_iter().find(|instance|instance.plugin_id==ID)).map(|instance|Binding{plugin_id:instance.plugin_id,instance_id:instance.instance_id,revision:instance.revision});
    if let Some(binding)=binding{
        if let Ok(mut registry)=host.remote_services.lock(){
            if let Err(error)=registry.emit(&binding,SERVICE,"changed",value){eprintln!("[sleep-timer] status event failed: {:?}",error.code);}
        }
    }
}


