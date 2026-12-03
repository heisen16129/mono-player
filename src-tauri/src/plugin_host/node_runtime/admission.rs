use crate::{models::plugin_host::{DesiredState,ErrorCode,HostError,Result,Runtime,ServiceExport},plugin_host::{archive,manifest::Trust,repository}};
use std::{collections::BTreeMap,path::Path};
pub(crate) const EXECUTE:&str="runtime.node.execute";
pub(crate) struct PreparedNode {
 pub manifest:crate::models::plugin_host::Manifest,pub trust:Trust,
 pub plugin_id:String,pub revision:String,pub module_id:String,pub entry:String,pub exports:Vec<ServiceExport>,pub grants:Vec<String>,pub files:BTreeMap<String,Vec<u8>>,
}
pub(crate) fn validate(stored:&repository::Package,module_id:&str)->Result<()> {
 if stored.desired!=DesiredState::Enabled{return Err(HostError::new(ErrorCode::PluginDisabled,"Node package is disabled"));}
 if !stored.grants.iter().any(|grant|grant==EXECUTE){return Err(HostError::new(ErrorCode::PermissionDenied,"Local code execution is not authorized"));}
 if stored.data_version!=stored.manifest.data_version{return Err(HostError::new(ErrorCode::Conflict,"Node package data migration is required"));}
 let module=stored.manifest.modules.iter().find(|module|module.id==module_id).ok_or_else(||HostError::new(ErrorCode::NotFound,"Node module is not declared"))?;
 if module.runtime!=Runtime::Node || stored.manifest.modules.iter().filter(|module|module.runtime==Runtime::Node).count()!=1{return Err(HostError::new(ErrorCode::Unsupported,"This Node adapter requires exactly one Node module"));}
 if !module.entry.ends_with(".mjs") || module.provides.is_empty() || module.provides.len()>32{return Err(HostError::invalid("Node modules require an ESM entry and bounded service declarations"));}
 Ok(())
}
// Execution requires stored user authorization for the installed revision.

pub(crate) fn prepare_package(stored:repository::Package,root:&Path,id:&str,module_id:&str)->Result<PreparedNode>{
 validate(&stored,module_id)?;
 let module=stored.manifest.modules.iter().find(|module|module.id==module_id).expect("validated Node module");
 let package=archive::load_with_trust(root,id,&stored.revision,stored.trust)?;
 if package.manifest!=stored.manifest{return Err(HostError::invalid("Node archive differs from the authorized installation"));}
 Ok(PreparedNode{plugin_id:id.into(),revision:stored.revision,module_id:module.id.clone(),entry:module.entry.clone(),exports:module.provides.clone(),grants:stored.grants,files:package.files,manifest:stored.manifest,trust:stored.trust})
}



/// Pick the largest Windows memory tier both declared and granted to this revision.
pub(super) fn memory_limits(prepared: &PreparedNode) -> (usize, usize) {
    for (permission, mib) in [
        ("runtime.node.memory.8g", 8192),
        ("runtime.node.memory.4g", 4096),
        ("runtime.node.memory.2g", 2048),
        ("runtime.node.memory.1g", 1024),
    ] {
        if prepared.manifest.permissions.iter().any(|item| item == permission)
            && prepared.grants.iter().any(|item| item == permission)
        {
            return (mib, mib);
        }
    }
    (256, 384)
}
