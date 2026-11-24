mod config;
mod policy;
mod worker;

use crate::models::plugin_host::{ErrorCode,HostError,Result,Runtime};
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::{Methods,CallContext},registry::{Policies,Registry}},commands::HostState,otel::Factory,repository};
use config::Config;
use policy::Policy;
use worker::{Writer,Guard,Proof,alive};
use serde_json::{Value,json};
use std::{sync::{Arc,Weak,Mutex,atomic::AtomicBool},path::PathBuf,time::{Duration,Instant}};
use tauri::Manager;
#[derive(Clone,Copy,PartialEq,Eq)]
pub(crate) enum Kind {Event,Log}
impl Kind {
    pub(crate) fn label(self)->&'static str{if self==Self::Event{"event"}else{"log"}}
    pub(crate) fn plugin(self)->&'static str{if self==Self::Event{"mono.event-reporting-backend"}else{"mono.log-reporting-backend"}}
    pub(crate) fn service(self)->&'static str{if self==Self::Event{"mono.event-recording"}else{"mono.log-recording"}}
    pub(crate) fn permission(self)->&'static str{if self==Self::Event{"events.record"}else{"logs.record"}}
    fn purpose(self)->&'static str{if self==Self::Event{"events"}else{"application"}}
    fn headers_env(self)->&'static str{if self==Self::Event{"MONO_EVENT_REPORTING_HEADERS"}else{"MONO_LOG_REPORTING_HEADERS"}}
    fn manifest(self)->&'static [u8]{if self==Self::Event{include_bytes!("event_reporting/manifest.json")}else{include_bytes!("log_reporting/manifest.json")}}
    fn contract(self)->Value{serde_json::from_slice(if self==Self::Event{include_bytes!("../../../packages/plugin-contracts/src/event-reporting-remote.json")}else{include_bytes!("../../../packages/plugin-contracts/src/log-reporting-remote.json")}).expect("compiled reporting contract")}
}
pub(crate) struct Adapter {config:Config,policy:Policy,writer:Writer,lease:Weak<AtomicBool>,network_configuration_error:bool}
impl Adapter {
    fn start(kind:Kind,config:Config,stream:Option<super::storage_files::RecordStream>,factory:Option<Factory>,lease:Weak<AtomicBool>,lifecycle:Arc<Mutex<Lifecycle>>)->Result<Arc<Self>>{
        config.validate()?;let policy=Policy::new(kind,&config)?;let mut network_configuration_error=false;
        let reporter=if config.recording_enabled && config.reporting_enabled{
            match config.reporter(kind).and_then(|options|{let factory=factory.ok_or_else(unavailable)?;if kind==Kind::Event{factory.create_event_reporter(options)}else{factory.create_log_reporter(options)}}){Ok(channel)=>Some(channel),Err(_)=>{network_configuration_error=true;None}}
        }else{None};
        let writer=Writer::start(kind,&config,stream,reporter,lease.clone(),lifecycle)?;
        Ok(Arc::new(Self{config,policy,writer,lease,network_configuration_error}))
    }
    fn record(&self,input:Value,source:&Value,guard:Guard)->Result<Value>{
        guard.check()?;if !alive(&self.lease){return Err(unavailable());}
        if !self.config.recording_enabled{return Ok(self.writer.filtered(true));}
        match self.policy.prepare(input,source)?{Some(record)=>self.writer.record(record,guard),None=>Ok(self.writer.filtered(false))}
    }
    fn status(&self)->Value{json!({"available":alive(&self.lease)&&self.writer.accepting(),"configurationError":self.network_configuration_error,"recordingEnabled":self.config.recording_enabled,"reportingEnabled":self.config.reporting_enabled,"pipeline":self.writer.status()})}
    fn shutdown(&self,timeout:Duration)->Result<Value>{self.writer.shutdown(timeout)}
}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Reporting service unavailable")}
pub(crate) fn bootstrap(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry){
    let factory=super::otel::ensure(db,life).ok();
    let root=match app.path().app_data_dir(){Ok(root)=>root.join("logs"),Err(_)=>return};
    for kind in [Kind::Event,Kind::Log]{
        let result=if kind==Kind::Event{super::event_reporting::mount(app,db,life,registry,root.clone(),factory.clone())}else{super::log_reporting::mount(app,db,life,registry,root.clone(),factory.clone())};
        if let Err(error)=result{if error.code!=ErrorCode::PluginDisabled{eprintln!("[{}] optional reporting bootstrap unavailable",kind.plugin());}}
    }
}
fn metadata(host:&HostState,binding:&Binding,module:&str)->Result<(Value,Runtime)>{
    let storage=host.catalog.lock().map_err(|_|unavailable())?;metadata_from(storage.as_ref().ok_or_else(unavailable)?,binding,module)
}
fn metadata_from(db:&impl crate::plugin_host::repository::Catalog,binding:&Binding,module:&str)->Result<(Value,Runtime)>{
    let package=repository::get(db,&binding.plugin_id)?.ok_or_else(unavailable)?;
    if package.revision!=binding.revision{return Err(unavailable());}
    let declaration=package.manifest.modules.iter().find(|declaration|declaration.id==module).ok_or_else(unavailable)?;
    Ok((json!({"pluginId":binding.plugin_id,"instanceId":binding.instance_id,"packageRevision":binding.revision,"moduleId":module,"runtime":declaration.runtime,"pluginVersion":package.manifest.version}),declaration.runtime.clone()))
}
fn required(kind:Kind,method:&str)->&'static str{match method{"record"=>kind.permission(),"status"=>"telemetry.status.read","flush"=>"telemetry.flush",_=>unreachable!()}}
pub(crate) fn mount(kind:Kind,app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,root:PathBuf,factory:Option<Factory>)->Result<Binding>{
    let shared:Arc<Mutex<Option<Arc<Adapter>>>>=Arc::default();
    let policies:Policies=[(kind.service().into(),["record","status","flush"].into_iter().map(|method|(method.into(),vec!["services.call".into(),required(kind,method).into()])).collect())].into();
    let methods:Methods=[(kind.service().into(),["record","status","flush"].into_iter().map(|method|{
        let app=app.clone();let shared=Arc::clone(&shared);
        let callback:super::remote::native::Method=Arc::new(move|params,context|{
            let host=app.state::<HostState>();super::requests::authorized_all(&host.lifecycle,&context.access.consumer_binding,&["services.call",required(kind,method)],||context.check())?;
            let adapter=shared.lock().map_err(|_|unavailable())?.clone();
            if method=="status" && adapter.is_none(){return Ok(json!({"available":false,"configurationError":true,"recordingEnabled":false,"reportingEnabled":false,"pipeline":null}));}
            let adapter=adapter.ok_or_else(unavailable)?;
            match method{
                "record"=>{let(source,_)=metadata(&host,&context.access.consumer_binding,&context.access.consumer_module)?;adapter.record(params,&source,remote_guard(context))},
                "status"=>Ok(adapter.status()),
                "flush"=>adapter.writer.flush(context.deadline.remaining().min(Duration::from_millis(adapter.config.shutdown_ms))),
                _=>unreachable!(),
            }
        });(method.into(),callback)
    }).collect())].into();
    use super::repository::Catalog;
    let mut mounted=None;
    let result=db.batch(|tx|{
        let binding=super::remote::builtin::mount(tx,life,registry,kind.manifest(),&json!([kind.contract()]),&policies,&Policies::new(),methods)?;
        mounted=Some(binding.clone());let snapshot=tx.configuration(&binding.plugin_id,&binding.revision);Ok((binding,snapshot))
    });
    let(binding,snapshot)=match result{Ok(value)=>value,Err(error)=>{if let Some(binding)=mounted{let _=life.request_stop(&binding.plugin_id,&binding.instance_id);let _=life.stopped(&binding.plugin_id,&binding.instance_id);}return Err(error);}};
    let initialize=(||{
        let snapshot=snapshot?;if !snapshot.valid{return Err(unavailable());}
        let config:Config=serde_json::from_value(snapshot.value).map_err(|_|HostError::invalid("Invalid reporting configuration"))?;config.validate()?;
        let stream=if config.recording_enabled{Some(super::storage_files::open_record_stream(root,kind.purpose(),config.stream(),life,registry)?)}else{None};
        Adapter::start(kind,config,stream,factory,life.authorize(&binding.plugin_id,&binding.instance_id,None)?.lease(),Arc::clone(&app.state::<HostState>().lifecycle))
    })();
    match initialize{
        Ok(adapter)=>{let host=app.state::<HostState>();let mut instances=host.reporting.lock().map_err(|_|unavailable())?;instances.retain(|entry|entry.upgrade().is_some_and(|adapter|alive(&adapter.lease)));instances.push(Arc::downgrade(&adapter));*shared.lock().map_err(|_|unavailable())?=Some(adapter);},
        Err(_)=>eprintln!("[{}] local reporting initialization unavailable",kind.plugin()),
    }
    Ok(binding)
}
fn remote_guard(context:&CallContext<'_>)->Guard{Guard{binding:context.access.consumer_binding.clone(),proof:Proof::Remote(context.guard()),deadline:Instant::now()+context.deadline.remaining(),remote:true}}

pub(crate) fn shutdown(app:&tauri::AppHandle){
    let Some(host)=app.try_state::<HostState>()else{return;};let deadline=Instant::now()+Duration::from_secs(3);
    let adapters=host.reporting.lock().map(|entries|entries.iter().filter_map(Weak::upgrade).collect::<Vec<_>>()).unwrap_or_default();
    for adapter in adapters{let _=adapter.shutdown(deadline.saturating_duration_since(Instant::now()));}
}
