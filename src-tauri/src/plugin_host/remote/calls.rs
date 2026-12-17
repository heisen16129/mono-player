use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::gateway::Binding};
use std::{collections::BTreeMap,sync::{Arc,Mutex,Weak,atomic::{AtomicBool,Ordering}}};
type Key=(String,String,String,String,String);
// Match the shared isolated-page request limit; the global cap remains independent.
const MAX_PENDING_PER_INSTANCE:usize=20;
struct Pending{handle:String,operation_id:Option<String>,record:Arc<super::operations::Record>}
#[derive(Default)]struct Early{entries:BTreeMap<Key,Weak<AtomicBool>>,counts:BTreeMap<String,usize>}
impl Early{
 fn remove(&mut self,key:&Key)->bool{if self.entries.remove(key).is_none(){return false;}if let Some(count)=self.counts.get_mut(&key.1){*count-=1;if *count==0{self.counts.remove(&key.1);}}true}
 fn prune(&mut self){self.entries.retain(|_,lease|lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)));self.counts.clear();for key in self.entries.keys(){*self.counts.entry(key.1.clone()).or_default()+=1;}}
}
#[derive(Default)]pub(crate) struct Calls{entries:Mutex<BTreeMap<Key,Pending>>,history:Mutex<super::operations::History>,early:Mutex<Early>,journal:Option<Arc<super::durable::Journal>>}
pub(crate) struct Ticket{owner:Weak<Calls>,key:Key,cancelled:Arc<AtomicBool>,record:Arc<super::operations::Record>,operation_id:Option<String>}
fn key(binding:&Binding,module:&str,id:&str)->Key{(binding.plugin_id.clone(),binding.instance_id.clone(),binding.revision.clone(),module.into(),id.into())}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Remote call registry is unavailable")}
impl Calls{
 pub(crate) fn persistent(storage:&crate::plugin_host::storage::domain::Domains)->Self{Self{journal:Some(Arc::new(super::durable::Journal::new(storage))),..Self::default()}}
 pub(crate) fn journal(&self)->Result<&Arc<super::durable::Journal>>{self.journal.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Durable operation history is unavailable"))}
 pub(crate) fn live_operations(&self,binding:&Binding,module:&str)->Result<Vec<String>>{Ok(self.entries.lock().map_err(|_|unavailable())?.iter().filter(|(key,_)|key.0==binding.plugin_id && key.1==binding.instance_id && key.2==binding.revision && key.3==module).filter_map(|(_,entry)|entry.operation_id.clone()).collect())}
 pub(crate) fn start_durable(self:&Arc<Self>,binding:&Binding,module:&str,id:&str,handle:&str,operation_id:&str,access:&super::access::Access)->Result<Ticket>{let writer=self.journal()?.writer(binding,module,operation_id,&access.service,&access.method,&access.binding.revision)?;self.start_record(binding,module,id,handle,Some(operation_id),Some(writer))}

 pub(crate) fn start(self:&Arc<Self>,binding:&Binding,module:&str,id:&str,handle:&str)->Result<Ticket>{
  self.start_operation(binding,module,id,handle,None)
 }
 pub(crate) fn start_operation(self:&Arc<Self>,binding:&Binding,module:&str,id:&str,handle:&str,operation_id:Option<&str>)->Result<Ticket>{
  if let Some(operation_id)=operation_id{if let Some(journal)=&self.journal{journal.unrecorded(binding,module,operation_id)?;}}
  self.start_record(binding,module,id,handle,operation_id,None)
 }
 fn start_record(self:&Arc<Self>,binding:&Binding,module:&str,id:&str,handle:&str,operation_id:Option<&str>,persistent:Option<super::durable::Writer>)->Result<Ticket>{
  let mut entries=self.entries.lock().map_err(|_|unavailable())?;let key=key(binding,module,id);
  if entries.contains_key(&key) || entries.len()>=256 || entries.keys().filter(|key|key.1==binding.instance_id).count()>=MAX_PENDING_PER_INSTANCE{return Err(HostError::new(ErrorCode::Conflict,"Remote call is already pending or capacity is exhausted"));}
  let early=self.early.lock().map_err(|_|unavailable())?.remove(&key);let cancelled=Arc::new(AtomicBool::new(early));let record=if let Some(id)=operation_id{self.history.lock().map_err(|_|unavailable())?.start(binding,module,handle,id,Arc::clone(&cancelled),persistent)?}else{Arc::new(super::operations::Record::new(Arc::clone(&cancelled)))};
  entries.insert(key.clone(),Pending{handle:handle.into(),operation_id:operation_id.map(str::to_string),record:Arc::clone(&record)});Ok(Ticket{owner:Arc::downgrade(self),key,cancelled,record,operation_id:operation_id.map(str::to_string)})
 }
 
 pub(crate) fn cancel_or_remember(&self,binding:&Binding,module:&str,id:&str,lease:Weak<AtomicBool>)->Result<()>{
  let entries=self.entries.lock().map_err(|_|unavailable())?;let key=key(binding,module,id);if let Some(entry)=entries.get(&key){return entry.record.cancel();}
  if !lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)){return Err(HostError::new(ErrorCode::PluginDisabled,"Page instance was revoked"));}
  let mut early=self.early.lock().map_err(|_|unavailable())?;if early.entries.contains_key(&key){return Ok(());}
  // Bound outstanding early-cancellation markers independently of a page's lifetime.
  if early.entries.len()>=65_536 || early.counts.get(&binding.instance_id).copied().unwrap_or(0)>=4096{early.prune();}
  if early.entries.len()>=65_536 || early.counts.get(&binding.instance_id).copied().unwrap_or(0)>=4096{return Err(HostError::new(ErrorCode::Conflict,"Page cancellation capacity is exhausted"));}
  *early.counts.entry(binding.instance_id.clone()).or_default()+=1;early.entries.insert(key,lease);Ok(())
 }
 pub(crate) fn prune(&self){if let Ok(mut early)=self.early.lock(){early.prune();}}
 pub(crate) fn cancel_handle(&self,binding:&Binding,module:&str,handle:&str)->Result<()>{
  for (key,pending) in self.entries.lock().map_err(|_|unavailable())?.iter(){if key.0==binding.plugin_id && key.1==binding.instance_id && key.2==binding.revision && key.3==module && pending.handle==handle{pending.record.cancel()?;}}Ok(())
 }
 pub(crate) fn status(&self,binding:&Binding,module:&str,handle:&str,id:&str)->Result<serde_json::Value>{self.history.lock().map_err(|_|unavailable())?.status(binding,module,handle,id)}
}
impl Ticket{
 pub(crate) fn inherit_cancellation(mut self,parent:&Ticket)->Self{self.cancelled=parent.cancel_flag();self}
 pub(crate) fn cancelled(&self)->bool{self.cancelled.load(Ordering::Acquire)}
 pub(crate) fn cancel_flag(&self)->Arc<AtomicBool>{Arc::clone(&self.cancelled)}
 pub(crate) fn check(&self)->Result<()>{if self.cancelled(){Err(HostError::new(ErrorCode::Cancelled,"Remote call was cancelled"))}else{Ok(())}}
 pub(crate) fn attempted(&self)->Result<()>{self.record.attempted()}
 pub(crate) fn returned(&self,ok:bool)->Result<()>{self.record.returned(ok)}
 pub(crate) fn progress(&self,value:serde_json::Value)->Result<()>{self.record.progress(value)}
 pub(crate) fn operation_id(&self)->Option<&str>{self.operation_id.as_deref()}
}
impl Drop for Ticket{fn drop(&mut self){self.record.finish();if let Some(owner)=self.owner.upgrade(){if let Ok(mut entries)=owner.entries.lock(){entries.remove(&self.key);}if let Some(id)=&self.operation_id{if let Ok(mut history)=owner.history.lock(){let binding=Binding{plugin_id:self.key.0.clone(),instance_id:self.key.1.clone(),revision:self.key.2.clone()};history.complete(&binding,&self.key.3,id);}}}}}

































#[cfg(test)]
mod capacity_tests {
    use super::*;

    #[test]
    fn one_instance_can_run_twenty_calls_and_reuse_a_released_slot() {
        let calls = Arc::new(Calls::default());
        let binding = Binding {
            plugin_id: "test.plugin".into(), instance_id: "test-instance".into(), revision: "test".into(),
        };
        let mut running = (0..20).map(|index|
            calls.start(&binding, "page", &format!("test-{index}"), "test-handle").unwrap()
        ).collect::<Vec<_>>();
        match calls.start(&binding, "page", "over-limit", "test-handle") {
            Ok(_) => panic!("the 21st request must be rejected"),
            Err(error) => assert_eq!(error.code, ErrorCode::Conflict),
        }
        drop(running.pop());
        assert!(calls.start(&binding, "page", "replacement", "test-handle").is_ok());
    }
}

