//! Lifecycle for the compiled QuickJS engine.
use crate::plugin_host::{gateway::Binding, lifecycle::Lifecycle, manifest::{self, Trust}, repository};
use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Result, RuntimeState};
use sha2::{Digest, Sha256};

pub(crate) const ID: &str = "mono.js-runtime";
const MANIFEST: &[u8] = include_bytes!("manifest.json");

pub(crate) fn ensure(db: &impl crate::plugin_host::repository::Catalog, lifecycle: &mut Lifecycle) -> Result<Binding> {
    let declaration=manifest::parse(MANIFEST,Trust::Builtin,env!("CARGO_PKG_VERSION"))?;
    let revision=format!("{:x}",Sha256::digest(MANIFEST));
    let package=repository::get(db,ID)?;
    if let Some(package)=&package {
        if package.desired==DesiredState::Disabled {
            return Err(HostError::new(ErrorCode::PluginDisabled,"JavaScript runtime is disabled"));
        }
    }
    let installed=package.as_ref().is_some_and(|package|package.trust==Trust::Builtin && package.revision==revision && package.manifest==declaration && package.data_version==declaration.data_version && package.grants.is_empty());
    if let Some(instance)=lifecycle.snapshot().into_iter().find(|instance|instance.plugin_id==ID) {
        if installed && instance.host_owned && instance.revision==revision && instance.state==RuntimeState::Running {
            return Ok(Binding{plugin_id:ID.into(),instance_id:instance.instance_id,revision});
        }
        lifecycle.request_stop(ID,&instance.instance_id)?;
        lifecycle.stopped(ID,&instance.instance_id)?;
    }
    let mut created=None;
    let result=db.batch(|transaction|{
        repository::install(transaction,&declaration,&revision,Trust::Builtin)?;
        repository::authorize(transaction,ID,&revision,&[])?;
        let instance=lifecycle.start_background(ID,&revision,Default::default())?;
        created=Some(instance.clone());lifecycle.ready(ID,&instance.instance_id)?;Ok(instance)
    });
    let instance=match result{Ok(instance)=>instance,Err(error)=>{if let Some(instance)=created{let _=lifecycle.request_stop(ID,&instance.instance_id);let _=lifecycle.stopped(ID,&instance.instance_id);}return Err(error);}};
    Ok(Binding{plugin_id:ID.into(),instance_id:instance.instance_id,revision})
}

pub(crate) fn lease(lifecycle: &Lifecycle) -> Result<std::sync::Weak<std::sync::atomic::AtomicBool>> {
    let instance = lifecycle.snapshot().into_iter().find(|instance| instance.plugin_id == ID && instance.host_owned && instance.state == RuntimeState::Running)
        .ok_or_else(|| HostError::new(ErrorCode::PluginDisabled, "JavaScript runtime is not running"))?;
    Ok(lifecycle.authorize(ID, &instance.instance_id, None)?.lease())
}
