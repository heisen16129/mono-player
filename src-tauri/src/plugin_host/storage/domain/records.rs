//! Existing plugin record operations, authorized and committed through storage-domain.
use crate::{models::{plugin_host::{ErrorCode,HostError,Request,Result,DesiredState},sqlite_domain::{DomainId,TableId,Owner,OperationDeclaration,OperationMode,DomainOperation,RecordOperation,RecordRuntime}},plugin_host::{storage::{collections,domain::{Domains,packages},sqlite::{Adapter,Session,Control}}}};
use serde_json::Value;
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Plugin record access is not authorized")}
fn authorize(session:&Session<'_>,input:&RecordOperation)->Result<()>{
 let binding=&input.binding;let package=packages::get(session,&binding.plugin_id)?.ok_or_else(||HostError::new(ErrorCode::NotFound,"Plugin is not installed"))?;
 if package.revision!=binding.revision || package.data_version!=package.manifest.data_version{return Err(HostError::new(ErrorCode::Conflict,"Plugin data revision or schema changed"));}
 let write=matches!(input.request.method.as_str(),"storage.kv.set"|"storage.kv.delete");let permission=if write{"storage.write"}else{"storage.read"};
 if package.desired!=DesiredState::Enabled || !package.grants.iter().any(|grant|grant==permission){return Err(denied());}
 match &input.runtime{
  RecordRuntime::Browser=>{},
  RecordRuntime::Delegated{provider}=>{
   if write{return Err(denied());}let source=packages::get(session,&provider.plugin_id)?.ok_or_else(denied)?;
   if source.revision!=provider.revision || source.desired!=DesiredState::Enabled || source.data_version!=source.manifest.data_version || !source.grants.iter().any(|grant|grant==crate::plugin_host::node_runtime::admission::EXECUTE){return Err(denied());}
  },
  RecordRuntime::Node=>if !package.grants.iter().any(|grant|grant==crate::plugin_host::node_runtime::admission::EXECUTE){return Err(denied());},
 }Ok(())
}
fn execute(session:&Session<'_>,input:RecordOperation)->Result<Value>{
 authorize(session,&input)?;let binding=input.binding;let request=input.request;
 if request.method=="storage.domain.get"{return super::read_with(&request,|collection,key,backend|{
  if backend!="sqlite"{return Err(HostError::invalid("Storage backend is not registered"));}
  collections::dispatch(session,&binding.plugin_id,&Request{api_version:2,request_id:request.request_id.clone(),method:"storage.kv.get".into(),params:serde_json::json!({"collection":collection,"key":key})})
 });}
 let mut request=request;let backend=request.params.as_object_mut().and_then(|input|input.remove("backend")).unwrap_or(serde_json::json!("sqlite"));
 if backend!="sqlite"{return Err(HostError::invalid("Storage backend is not registered"));}collections::dispatch(session,&binding.plugin_id,&request)
}
struct Read;
struct Write;
impl DomainOperation for Read{
 type Input=RecordOperation;type Output=Value;
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"pluginRecords.read",domains:&[DomainId::PluginCatalog,DomainId::PluginRecords],reads:&[TableId::Packages,TableId::Records,TableId::StorageClock,TableId::StorageChanges,TableId::StorageAllowance],writes:&[],mode:OperationMode::ReadOnly};
 fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl DomainOperation for Write{
 type Input=RecordOperation;type Output=Value;
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"pluginRecords.write",domains:&[DomainId::PluginCatalog,DomainId::PluginRecords],reads:&[TableId::Packages,TableId::Records,TableId::StorageClock,TableId::StorageChanges,TableId::StorageAllowance],writes:&[TableId::Records,TableId::StorageClock,TableId::StorageChanges],mode:OperationMode::WriteTransaction};
 fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Read{fn execute(session:&Session<'_>,input:Self::Input)->Result<Value>{execute(session,input)}}
impl Adapter for Write{fn execute(session:&Session<'_>,input:Self::Input)->Result<Value>{execute(session,input)}}
pub(crate) fn dispatch(domains:&Domains,input:RecordOperation,control:&Control,wait:bool)->Result<Value>{
 if matches!(input.request.method.as_str(),"storage.kv.set"|"storage.kv.delete"){
  if wait{domains.run::<Write>(Owner::Host,input,control)}else{domains.run_immediate::<Write>(Owner::Host,input,control)}
 }else if wait{domains.run::<Read>(Owner::Host,input,control)}else{domains.run_immediate::<Read>(Owner::Host,input,control)}
}
struct Authorize;
impl DomainOperation for Authorize{
 type Input=RecordOperation;type Output=();
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"pluginRecords.authorizeJson",domains:&[DomainId::PluginCatalog],reads:&[TableId::Packages],writes:&[],mode:OperationMode::ReadOnly};
 fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Authorize{fn execute(session:&Session<'_>,input:Self::Input)->Result<()>{authorize(session,&input)}}
pub(crate) fn authorize_request(domains:&Domains,input:RecordOperation,control:&Control,wait:bool)->Result<()>{if wait{domains.run::<Authorize>(Owner::Host,input,control)}else{domains.run_immediate::<Authorize>(Owner::Host,input,control)}}




