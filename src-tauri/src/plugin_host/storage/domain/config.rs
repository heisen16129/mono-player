use super::packages;
use crate::{models::{plugin_host::{Result,HostError,ErrorCode,config::{ConfigKey,ConfigWrite,ConfigSnapshot}},sqlite_domain::{DomainId,TableId,Owner,OperationDeclaration,OperationMode,DomainOperation}},plugin_host::{configuration,repository::Package,storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}}};
use rusqlite::params;
mod runtime;
pub(crate) use runtime::{read_runtime,save_runtime};
fn invalid()->HostError{HostError::invalid("Invalid plugin configuration")}
fn package(session:&Session<'_>,key:&ConfigKey)->Result<Package>{
    let package=packages::get(session,&key.id)?.ok_or_else(||HostError::new(ErrorCode::NotFound,"Plugin is not installed"))?;
    if package.revision!=key.package_revision{return Err(HostError::new(ErrorCode::Conflict,"Plugin revision changed"));}
    if package.manifest.config_schema.is_none(){return Err(HostError::new(ErrorCode::NotFound,"Plugin has no configuration schema"));}Ok(package)
}
fn stored(session:&Session<'_>,id:&str)->Result<(u64,Option<String>)>{
    let rows=session.query("SELECT revision,value FROM plugin_host_config WHERE plugin_id=?1",[id],|row|Ok((row.get::<_,u64>(0)?,row.get::<_,String>(1)?)))?;
    let(revision,value)=rows.into_iter().next().map_or((0,None),|(revision,value)|(revision,Some(value)));
    if revision>configuration::MAX_REVISION{return Err(invalid());}Ok((revision,value))
}
struct Read;
impl DomainOperation for Read{
    type Input=ConfigKey;type Output=ConfigSnapshot;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"hostConfig.read",domains:&[DomainId::PluginCatalog,DomainId::PluginConfig],reads:&[TableId::Packages,TableId::Config],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &ConfigKey)->Result<()>{Ok(())}
}
impl Adapter for Read{
    fn execute(session:&Session<'_>,key:ConfigKey)->Result<ConfigSnapshot>{
        let package=package(session,&key)?;let(revision,raw)=stored(session,&key.id)?;
        Ok(configuration::snapshot(package.manifest.config_schema.as_ref().unwrap(),raw,&key.package_revision,revision))
    }
}
struct Save;
impl DomainOperation for Save{
    type Input=ConfigWrite;type Output=ConfigSnapshot;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"hostConfig.save",domains:&[DomainId::PluginCatalog,DomainId::PluginConfig],reads:&[TableId::Packages,TableId::Config],writes:&[TableId::Config],mode:OperationMode::WriteTransaction};
    fn validate(_: &ConfigWrite)->Result<()>{Ok(())}
}
impl Adapter for Save{
    fn execute(session:&Session<'_>,input:ConfigWrite)->Result<ConfigSnapshot>{
        let package=package(session,&input.key)?;configuration::validate_value(package.manifest.config_schema.as_ref().unwrap(),&input.value)?;
        let(current,_)=stored(session,&input.key.id)?;
        if input.revision!=current || current>=configuration::MAX_REVISION{return Err(HostError::new(ErrorCode::Conflict,"Plugin configuration changed; reload before saving"));}
        let raw=serde_json::to_string(&input.value).map_err(|_|invalid())?;
        session.execute("INSERT INTO plugin_host_config(plugin_id,revision,value) VALUES(?1,?2,?3) ON CONFLICT(plugin_id) DO UPDATE SET revision=excluded.revision,value=excluded.value",params![input.key.id,current+1,raw])?;
        Ok(ConfigSnapshot{package_revision:input.key.package_revision,revision:current+1,value:input.value,valid:true})
    }
}
pub(crate) fn read_session(session:&Session<'_>,key:ConfigKey)->Result<ConfigSnapshot>{Read::execute(session,key)}
pub(crate) fn read(engine:&Domains,key:ConfigKey,control:&Control)->Result<ConfigSnapshot>{engine.run::<Read>(Owner::Host,key,control)}
pub(crate) fn save(engine:&Domains,input:ConfigWrite,control:&Control)->Result<ConfigSnapshot>{engine.run::<Save>(Owner::Host,input,control)}



