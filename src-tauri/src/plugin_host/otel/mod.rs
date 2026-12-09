mod options;
mod reporter;
mod transport;

pub(crate) use options::ReporterOptions;
pub(crate) use reporter::Reporter;
use super::{gateway::Binding,lifecycle::Lifecycle,manifest::{self,Trust},repository};
use crate::models::plugin_host::{DesiredState,ErrorCode,HostError,Result,RuntimeState};
use sha2::{Digest,Sha256};
use std::sync::{Arc,Weak,atomic::AtomicBool};
pub(crate) const ID:&str="mono.otel-host-service";
#[derive(Clone)]
pub(crate) struct Factory {lease:Weak<AtomicBool>}
impl Factory {
    pub(crate) fn create_event_reporter(&self,options:ReporterOptions)->Result<Arc<Reporter>>{Reporter::create(options,self.lease.clone(),true)}
    pub(crate) fn create_log_reporter(&self,options:ReporterOptions)->Result<Arc<Reporter>>{Reporter::create(options,self.lease.clone(),false)}
}
pub(crate) fn ensure(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle)->Result<Factory>{
    let source=include_bytes!("manifest.json");let declaration=manifest::parse(source,Trust::Builtin,env!("CARGO_PKG_VERSION"))?;let revision=format!("{:x}",Sha256::digest(source));
    if repository::get(db,ID)?.is_some_and(|package|package.desired==DesiredState::Disabled){return Err(HostError::new(ErrorCode::PluginDisabled,"OTel service is disabled"));}
    if let Some(instance)=life.snapshot().into_iter().find(|instance|instance.plugin_id==ID){
        if instance.revision==revision && instance.state==RuntimeState::Running{return Ok(Factory{lease:instance.lease()});}
        life.request_stop(ID,&instance.instance_id)?;life.stopped(ID,&instance.instance_id)?;
    }
    let mut created=None;
    let result=db.batch(|tx|{
        repository::install(tx,&declaration,&revision,Trust::Builtin)?;repository::authorize(tx,ID,&revision,&[])?;
        let instance=life.start_background(ID,&revision,Default::default())?;created=Some(instance.clone());life.ready(ID,&instance.instance_id)?;Ok(instance)
    });
    let instance=match result{Ok(instance)=>instance,Err(error)=>{if let Some(instance)=created{let _=life.request_stop(ID,&instance.instance_id);let _=life.stopped(ID,&instance.instance_id);}return Err(error);}};
    let binding=Binding{plugin_id:ID.into(),instance_id:instance.instance_id,revision};
    Ok(Factory{lease:life.authorize(ID,&binding.instance_id,None)?.lease()})
}
