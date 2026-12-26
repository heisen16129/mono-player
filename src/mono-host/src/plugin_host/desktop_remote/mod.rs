//! Explicit Remote surface for the compiled desktop lyrics service.
pub(crate) mod operations;


use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use serde_json::Value;
pub(crate) use super::remote::builtin::Backend;
pub(crate) const ID:&str="mono.desktop-lyrics-host-service";
pub(crate) const SERVICE:&str=ID;
const MANIFEST:&[u8]=include_bytes!("package.json");
pub(crate) const METHODS:&[(&str,&str,&str)]=&[
    ("publishLyrics","desktop.lyrics.publish","desktop.presentation.write"),
    ("setDesktopContent","desktop.presentation.content","desktop.presentation.write"),
    ("setDesktopClock","desktop.presentation.clock","desktop.presentation.write"),
    ("parseLyrics","desktop.lyrics.parse","desktop.presentation.read"),
    ("readPresentation","desktop.presentation.read","desktop.presentation.read"),
];
fn contract()->Value{serde_json::from_slice(include_bytes!("../../../contracts/src/desktop-remote.json")).expect("compiled desktop contract")}
fn policies()->Policies{[(SERVICE.into(),METHODS.iter().map(|(name,_,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into()}
fn event_policies() -> Policies {
    let events = [("lyricsChanged", "desktop.presentation.read")];
    [(SERVICE.into(), events.into_iter().map(|(topic, permission)| {
        (topic.into(), vec!["services.subscribe".into(), permission.into()])
    }).collect())].into()
}
pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,methods:Methods)->Result<Binding>{
    super::remote::builtin::mount(db,life,registry,MANIFEST,&serde_json::json!([contract()]),&policies(),&event_policies(),methods)
}
pub(crate) fn ensure(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,methods:Methods)->Result<Binding>{
    if super::repository::get(db,ID)?.is_some_and(|package|package.desired==crate::models::plugin_host::DesiredState::Disabled){return Err(HostError::new(ErrorCode::PluginDisabled,"Desktop backend is disabled"));}
    if let Some(binding)=registry.rust_provider_binding(ID,SERVICE){
        if life.authorize(ID,&binding.instance_id,None).is_ok(){return Ok(binding);}
    }
    mount(db,life,registry,methods)
}
pub(crate) fn implementations(app:&crate::context::HostContext,backend:Backend)->Methods{
    let methods:Methods=[(SERVICE.into(),METHODS.iter().map(|(name,business,_)|{
        let app=app.clone();let business=*business;
        let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{
            context.check()?;
            let request=crate::models::plugin_host::Request{api_version:2,request_id:uuid::Uuid::new_v4().to_string(),method:business.into(),params};
            let value=backend(&app,&request,context)?;
            if business=="desktop.presentation.read" {
                return serde_json::to_string(&value).map(Value::String).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode desktop presentation"));
            }
            Ok(value)
        });((*name).into(),method)
    }).collect())].into();
    methods
}


pub(crate) fn emit(app: &crate::context::HostContext, topic: &str, value: &Value) {
 
 let Some(host)=app.try_state::<super::commands::HostState>()else{return;};
 if let Ok(mut registry)=host.remote_services.lock(){let _=registry.emit_rust(ID,SERVICE,topic,value);};
}
