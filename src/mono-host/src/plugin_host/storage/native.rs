//! Host implementation of mono.storage. It owns registrations, not SQL execution.
use super::sqlite::{Backend,Control};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use std::sync::{Arc,Mutex};
#[derive(Default)]
pub(super) struct Storage {state:Mutex<State>,root:Option<std::path::PathBuf>,files:Mutex<()>,memory:Mutex<super::memory::Memory>}
#[derive(Default)]
struct State {sqlite:Option<Backend>,domain:bool,closed:bool}
impl Storage {
 pub(super) fn register_sqlite(&self,backend:Backend)->Result<()>{
  let mut state=self.state.lock().map_err(|_|unavailable())?;
  if state.closed || state.sqlite.is_some(){return Err(HostError::new(ErrorCode::Conflict,"Storage backend unavailable or duplicate: sqlite"));}
  state.sqlite=Some(backend);Ok(())
 }
 pub(super) fn mount_domain(&self)->Result<()>{
  let mut state=self.state.lock().map_err(|_|unavailable())?;
  if state.closed || state.domain{return Err(HostError::new(ErrorCode::Conflict,"Storage form already mounted: domain"));}
  state.domain=true;Ok(())
 }
 pub(super) fn sqlite(&self)->Result<Backend>{
  let state=self.state.lock().map_err(|_|unavailable())?;
  if state.closed{return Err(unavailable());}
  if !state.domain{return Err(HostError::new(ErrorCode::ServiceUnavailable,"Storage form is not mounted: domain"));}
  state.sqlite.clone().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Storage backend is not registered: sqlite"))
 }
 pub(super) fn files<T>(&self,control:&Control,operation:impl FnOnce(&std::path::Path)->Result<T>)->Result<T>{
  let _guard=loop{control.verify()?;match self.files.try_lock(){Ok(guard)=>break guard,Err(std::sync::TryLockError::WouldBlock)=>std::thread::sleep(std::time::Duration::from_millis(1)),Err(_)=>return Err(unavailable())}};
  self.sqlite()?;let root=self.root.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"JSON storage backend is unavailable"))?;
  control.verify()?;let result=operation(root);control.verify()?;result
 }
 pub(super) fn drain_files(&self,control:&Control)->Result<()>{loop{control.verify()?;match self.files.try_lock(){Ok(_guard)=>return Ok(()),Err(std::sync::TryLockError::WouldBlock)=>std::thread::sleep(std::time::Duration::from_millis(1)),Err(_)=>return Err(unavailable())}}}
 pub(super) fn memory(&self,plugin:&str,request:&crate::models::plugin_host::Request,control:&Control)->Result<serde_json::Value>{
  let state=self.state.lock().map_err(|_|unavailable())?;
  if state.closed || !state.domain{return Err(unavailable());}
  control.verify()?;
  self.memory.lock().map_err(|_|unavailable())?.dispatch(plugin,request)
 }
 pub(super) fn native_memory<T>(&self,operation:impl FnOnce(&mut super::memory::Memory)->T)->Result<T>{
  let state=self.state.lock().map_err(|_|unavailable())?;
  if state.closed || !state.domain{return Err(unavailable());}
  let mut memory=self.memory.lock().map_err(|_|unavailable())?;
  Ok(operation(&mut memory))
 }
 pub(super) fn shutdown(&self)->Result<Option<Backend>>{
  let mut state=self.state.lock().map_err(|_|unavailable())?;state.closed=true;state.domain=false;self.memory.lock().map_err(|_|unavailable())?.clear();Ok(state.sqlite.take())
 }
}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Storage registry is unavailable")}
pub(super) fn mount(backend:Backend,root:Option<std::path::PathBuf>)->Result<Arc<Storage>>{
 let storage=Arc::new(Storage{root,..Storage::default()});storage.register_sqlite(backend)?;storage.mount_domain()?;Ok(storage)
}
