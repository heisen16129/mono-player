//! Native memory-domain operations, routed through the existing storage registry.
use super::Domains;
use crate::models::{plugin_host::{ErrorCode,HostError,Result},sqlite_domain::{Owner,TableId,DomainOperation},storage_memory::{MemoryDomain,MemorySlot}};
use crate::plugin_host::storage::sqlite::Control;
use serde::{Serialize,de::DeserializeOwned};
use serde_json::Value;

impl Domains {
 pub(crate) fn cached<T:Serialize+DeserializeOwned>(&self,owner:Owner,slot:MemorySlot,query:Value,control:&Control,load:impl FnOnce()->Result<T>)->Result<T>{
  if slot.domain().owner()!=owner{return Err(HostError::new(ErrorCode::PermissionDenied,"Memory domain owner mismatch"));}
  control.verify()?;
  let(generation,value)=self.storage.native_memory(|memory|memory.read_native(slot,&query))?;
  if let Some(value)=value{return serde_json::from_value(value).map_err(|_|HostError::invalid("Invalid memory domain snapshot"));}
  let value=load()?;control.verify()?;
  let snapshot=serde_json::to_value(&value).map_err(|_|HostError::invalid("Cannot encode memory domain snapshot"))?;
  self.storage.native_memory(|memory|memory.put_native(slot,query,generation,snapshot))?;
  Ok(value)
 }
 pub(crate) fn invalidate_memory(&self,owner:Owner,domain:MemoryDomain)->Result<()>{
  if domain.owner()!=owner{return Err(HostError::new(ErrorCode::PermissionDenied,"Memory domain owner mismatch"));}
  self.storage.native_memory(|memory|memory.invalidate_native(domain))
 }
 pub(super) fn after_write<A:DomainOperation>(&self,result:&Result<A::Output>){
  if result.is_err(){return;}
  if A::DECLARATION.writes.iter().any(|table|matches!(table,TableId::Tracks|TableId::Favorites|TableId::Playlists|TableId::PlaylistTracks|TableId::LibraryDirectories)){
   if let Err(error)=self.invalidate_memory(Owner::Library,MemoryDomain::Library){eprintln!("[library] memory invalidation failed: {error}");}
  }
 }
}


