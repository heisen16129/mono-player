//! Host implementation of mono.storage-domain for compiled physical-table domains.
//! Consumers own this service handle; the SQLite backend never escapes the registry.
use super::catalog;
use crate::{models::{plugin_host::{ErrorCode,HostError,Result},sqlite_domain::{Owner,DomainOperation}},plugin_host::storage::{native::{self,Storage},sqlite::{Adapter,Control,Backend}}};
use std::{path::Path,sync::{Arc,Weak}};
#[derive(Clone)]
pub(crate) struct Domains {pub(super) storage:Arc<Storage>}
#[derive(Clone)]
pub(crate) struct WeakDomains {storage:Weak<Storage>}
impl WeakDomains {pub(crate) fn upgrade(&self)->Option<Domains>{self.storage.upgrade().map(|storage|Domains{storage})}}
impl Domains {
 /// Host boot mounts the registry, SQLite backend and domain form before business services.
 pub(crate) fn open(root:&Path)->Result<Self>{Ok(Self{storage:native::mount(Backend::open(root)?,Some(root.to_path_buf()))?})}
 
 
 pub(crate) fn downgrade(&self)->WeakDomains{WeakDomains{storage:Arc::downgrade(&self.storage)}}
 fn resolve<A:DomainOperation>(&self,owner:Owner)->Result<Backend>{
  catalog::validate(A::DECLARATION).map_err(|_|HostError::invalid("Invalid native domain declaration"))?;
  if A::DECLARATION.domains.iter().any(|domain|domain.owner()!=owner){return Err(HostError::new(ErrorCode::PermissionDenied,"Storage domain owner mismatch"));}
  // Existing compiled physical-table domains all route to the registered SQLite backend.
  self.storage.sqlite()
 }
 pub(crate) fn run<A:Adapter>(&self,owner:Owner,input:A::Input,control:&Control)->Result<A::Output>{let result=self.resolve::<A>(owner)?.run::<A>(owner,input,control);self.after_write::<A>(&result);result}
 pub(crate) fn run_immediate<A:Adapter>(&self,owner:Owner,input:A::Input,control:&Control)->Result<A::Output>{let result=self.resolve::<A>(owner)?.run_immediate::<A>(owner,input,control);self.after_write::<A>(&result);result}
 pub(crate) fn close(&self,control:&Control)->Result<()>{if let Some(backend)=self.storage.shutdown()?{backend.close(control)?;}self.storage.drain_files(control)}
 pub(crate) fn memory(&self,plugin:&str,request:&crate::models::plugin_host::Request,control:&Control)->Result<serde_json::Value>{self.storage.memory(plugin,request,control)}
 pub(crate) fn files<T>(&self,control:&Control,operation:impl FnOnce(&Path)->Result<T>)->Result<T>{self.storage.files(control,operation)}
 
}


