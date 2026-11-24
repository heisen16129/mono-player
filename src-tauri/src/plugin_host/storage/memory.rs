//! Host-owned volatile records; no file or SQLite data IO.
use super::document::{self,Document};
use crate::models::plugin_host::{HostError,Request,Result};
use serde_json::Value;
use std::collections::BTreeMap;
use crate::models::storage_memory::{MemoryDomain,MemorySlot};

#[derive(Default)]
struct NativeDomain { generation:u64, records:BTreeMap<MemorySlot,(Value,Value)> }

#[derive(Default)]
pub(super) struct Memory { documents:BTreeMap<String,Document>, native:BTreeMap<MemoryDomain,NativeDomain> }
impl Memory {
 pub(super) fn read_native(&mut self,slot:MemorySlot,query:&Value)->(u64,Option<Value>){
  let domain=self.native.entry(slot.domain()).or_default();
  (domain.generation,domain.records.get(&slot).filter(|(key,_)|key==query).map(|(_,value)|value.clone()))
 }
 pub(super) fn put_native(&mut self,slot:MemorySlot,query:Value,generation:u64,value:Value){
  let domain=self.native.entry(slot.domain()).or_default();
  if domain.generation==generation{domain.records.insert(slot,(query,value));}
 }
 pub(super) fn invalidate_native(&mut self,name:MemoryDomain){
  let domain=self.native.entry(name).or_default();domain.generation+=1;domain.records.clear();
 }
 pub(super) fn dispatch(&mut self,plugin:&str,request:&Request)->Result<Value>{
  let document=self.documents.entry(plugin.into()).or_default();
  if request.method=="storage.domain.get" {
   return super::domain::read_with(request,|collection,key,backend|{
    if backend!="memory"{return Err(HostError::invalid("Storage backend is not registered"));}
    document::dispatch(document,&Request{api_version:2,request_id:request.request_id.clone(),method:"storage.kv.get".into(),params:serde_json::json!({"collection":collection,"key":key})})
   });
  }
  let mut request=request.clone();
  request.params.as_object_mut().and_then(|input|input.remove("backend"));
  document::dispatch(document,&request)
 }
 pub(super) fn clear(&mut self){self.documents.clear();self.native.clear();}
}
