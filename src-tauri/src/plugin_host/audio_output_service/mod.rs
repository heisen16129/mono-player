pub(crate) mod devices;
mod operations;
mod runtime;
mod events;
use crate::models::plugin_host::Result;
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use serde_json::{Value,json};
pub(crate) const SERVICE:&str="mono.audio-output-host-service";
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
 runtime::restore(app);
 let spec:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/audio-output-remote.json")).expect("compiled business contract");
 let names=&[("listDevices","playback.read"),("getState","playback.read"),("selectDevice","playback.control"),("nextDevice","playback.control"),("setVolume","playback.control"),("volumeUp","playback.control"),("volumeDown","playback.control"),("setMuted","playback.control")];
 let policies:Policies=[(SERVICE.into(),names.iter().map(|(name,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into();
 let implementations:Methods=[(SERVICE.into(),names.iter().map(|(name,_)|{let app=app.clone();let name=*name;let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{operations::dispatch(&app,name,params,context)});(name.into(),method)}).collect())].into();
 let events:Policies=[(SERVICE.into(),["changed", "outputDeviceFallback"].into_iter().map(|topic|{
  (topic.into(),vec!["services.subscribe".into(),"playback.read".into()])
 }).collect())].into();
 let binding=super::remote::builtin::mount(db,life,registry,include_bytes!("package.json"),&json!([spec]),&policies,&events,implementations)?;
 runtime::monitor(app,&binding);
 Ok(binding)
}
