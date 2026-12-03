use super::{package,Read,Save};
use crate::{models::{plugin_host::{Result,HostError,ErrorCode,DesiredState,config::{ConfigRuntime,RuntimeConfigKey,RuntimeConfigWrite,ConfigWrite,ConfigSnapshot}},sqlite_domain::{DomainId,TableId,Owner,OperationDeclaration,OperationMode,DomainOperation}},plugin_host::{node_runtime::admission::EXECUTE,repository::Package,storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}}};
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Runtime configuration access is not authorized")}
fn authorize(package:&Package,runtime:&ConfigRuntime,permission:&str)->Result<()>{
    if package.data_version!=package.manifest.data_version{return Err(HostError::new(ErrorCode::Conflict,"Plugin data migration is required"));}
    if package.desired!=DesiredState::Enabled || !package.grants.iter().any(|grant|grant==permission){return Err(denied());}
    match runtime{
        ConfigRuntime::Browser=>{},
        ConfigRuntime::Node=>if permission!="config.read" || !package.grants.iter().any(|grant|grant==EXECUTE){return Err(denied());},
    }Ok(())
}
struct RuntimeRead;
impl DomainOperation for RuntimeRead{
    type Input=RuntimeConfigKey;type Output=ConfigSnapshot;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"hostConfig.runtimeRead",domains:&[DomainId::PluginCatalog,DomainId::PluginConfig],reads:&[TableId::Packages,TableId::Config],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for RuntimeRead{
    fn execute(session:&Session<'_>,input:RuntimeConfigKey)->Result<ConfigSnapshot>{
        let package=package(session,&input.key)?;authorize(&package,&input.runtime,"config.read")?;
        let snapshot=Read::execute(session,input.key)?;
        if !snapshot.valid{return Err(HostError::new(ErrorCode::Conflict,"Plugin settings must be repaired in the manager"));}Ok(snapshot)
    }
}
struct RuntimeSave;
impl DomainOperation for RuntimeSave{
    type Input=RuntimeConfigWrite;type Output=ConfigSnapshot;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"hostConfig.runtimeSave",domains:&[DomainId::PluginCatalog,DomainId::PluginConfig],reads:&[TableId::Packages,TableId::Config],writes:&[TableId::Config],mode:OperationMode::WriteTransaction};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for RuntimeSave{
    fn execute(session:&Session<'_>,input:RuntimeConfigWrite)->Result<ConfigSnapshot>{
        let package=package(session,&input.context.key)?;authorize(&package,&input.context.runtime,"config.write")?;
        if input.claimed_revision!=input.context.key.package_revision{return Err(HostError::new(ErrorCode::Conflict,"Configuration belongs to another package revision"));}
        Save::execute(session,ConfigWrite{key:input.context.key,revision:input.revision,value:input.value})
    }
}
pub(crate) fn read_runtime(engine:&Domains,input:RuntimeConfigKey,control:&Control)->Result<ConfigSnapshot>{engine.run::<RuntimeRead>(Owner::Host,input,control)}
pub(crate) fn save_runtime(engine:&Domains,input:RuntimeConfigWrite,control:&Control)->Result<ConfigSnapshot>{engine.run::<RuntimeSave>(Owner::Host,input,control)}
