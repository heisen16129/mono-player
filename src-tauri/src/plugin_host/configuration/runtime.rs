use super::{Empty,Update,invalid};
use crate::{models::plugin_host::{Result,HostError,ErrorCode,Request,config::{ConfigKey,ConfigRuntime,RuntimeConfigKey,RuntimeConfigWrite}},plugin_host::{gateway::Binding,storage::{domain::config,domain::{Domains},sqlite::{Control}}}};
use serde_json::Value;
pub(crate) fn dispatch(engine:&Domains,binding:&Binding,request:&Request,runtime:ConfigRuntime,control:&Control)->Result<Value>{
    let context=RuntimeConfigKey{key:ConfigKey{id:binding.plugin_id.clone(),package_revision:binding.revision.clone()},runtime};
    let snapshot=match request.method.as_str(){
        "config.get"=>{serde_json::from_value::<Empty>(request.params.clone()).map_err(|_|invalid())?;config::read_runtime(engine,context,control)?},
        "config.set"=>{let input:Update=serde_json::from_value(request.params.clone()).map_err(|_|invalid())?;config::save_runtime(engine,RuntimeConfigWrite{context,claimed_revision:input.package_revision,revision:input.revision,value:input.value},control)?},
        _=>return Err(HostError::new(ErrorCode::NotFound,"Configuration method not found")),
    };serde_json::to_value(snapshot).map_err(|_|invalid())
}

