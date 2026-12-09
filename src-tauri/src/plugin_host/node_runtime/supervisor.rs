use super::{admission::PreparedNode,assets::Assets,process::{Process,Reply}};
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{gateway::Binding,lifecycle::Lifecycle,requests::Deadline}};
use serde_json::Value;
use std::{collections::BTreeMap,path::Path,sync::{Arc,Mutex,RwLock,TryLockError,atomic::{AtomicBool,AtomicUsize,Ordering}},thread,time::Duration};

const MAX_PENDING_CALLS: usize = 8;

struct Slot{binding:Binding,process:RwLock<Option<Process>>,pending:AtomicUsize}
struct CallReservation<'a>(&'a AtomicUsize);
impl Drop for CallReservation<'_>{
 fn drop(&mut self){self.0.fetch_sub(1,Ordering::AcqRel);}
}
// The map lock covers reservations only. Runtime IO uses an independent slot;
// a busy instance cannot hold the registry or another instance's process lock.
pub(crate) struct Supervisor{subprocess:Arc<crate::plugin_host::subprocess::service::Service>,lifecycle:Arc<Mutex<Lifecycle>>,slots:Mutex<BTreeMap<String,Arc<Slot>>>,host_api:Option<Arc<super::host_api::OwnData>>,closing:AtomicBool,runtime_notifier:Arc<crate::plugin_host::runtime_entries::Notifier>,quota:Arc<crate::plugin_host::runtime_quota::Quota>}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Node supervisor is unavailable")}
fn busy()->HostError{HostError::new(ErrorCode::Conflict,"Node instance call queue is full")}
impl Supervisor{
 pub(crate) fn set_gateway(&self,gateway:super::host_api::Gateway){if let Some(host)=&self.host_api{host.bind_gateway(gateway);}}
 pub(crate) fn bind_gateway(&self,app:tauri::AppHandle){
  let notify=app.clone();self.runtime_notifier.bind_notifier(move||{
   crate::plugin_host::runtime_entries::changed(&notify);
   crate::plugin_host::sources_remote::notify_availability(&notify);
  });
  self.set_gateway(Arc::new(move|binding,module,request,deadline,sink|{
   use tauri::Manager;let state=app.state::<crate::plugin_host::commands::HostState>();
   super::remote_client::dispatch(&state,binding,module,request,deadline,sink)
  }));
 }

 pub(crate) fn new(lifecycle:Arc<Mutex<Lifecycle>>,subprocess:Arc<crate::plugin_host::subprocess::service::Service>)->Self{Self{subprocess,lifecycle,slots:Mutex::default(),host_api:None,closing:AtomicBool::new(false),runtime_notifier:Default::default(),quota:Arc::default()}}
 pub(crate) fn with_host(lifecycle:Arc<Mutex<Lifecycle>>,host_api:Arc<super::host_api::OwnData>,subprocess:Arc<crate::plugin_host::subprocess::service::Service>)->Self{Self{host_api:Some(host_api),..Self::new(lifecycle,subprocess)}}
 pub(crate) fn with_runtime(lifecycle:Arc<Mutex<Lifecycle>>,host_api:Arc<super::host_api::OwnData>,quota:Arc<crate::plugin_host::runtime_quota::Quota>,runtime_notifier:Arc<crate::plugin_host::runtime_entries::Notifier>,subprocess:Arc<crate::plugin_host::subprocess::service::Service>)->Self{Self{quota,runtime_notifier,..Self::with_host(lifecycle,host_api,subprocess)}}
 pub(crate) fn start(&self,assets:&Assets,prepared:PreparedNode,cache:&Path,binding:Binding,deadline:Deadline)->Result<Value>{
  deadline.check()?;
  self.accepting()?;
  let slot=Arc::new(Slot{binding:binding.clone(),process:RwLock::new(None),pending:AtomicUsize::new(0)});
  // Holding this slot while reserving prevents stop/reap from mistaking a
  // startup reservation for a completed process.
  let mut process=slot.process.write().map_err(|_|unavailable())?;
  self.reserve(&slot)?;
  let result=(||{
   *process=Some(Process::prepare(&self.subprocess,&self.lifecycle,assets,prepared,cache,binding.clone(),deadline)?);
   let process=process.as_mut().unwrap();if let Some(host)=&self.host_api{process.attach_host_api(Arc::clone(host));}process.activate(&self.lifecycle,deadline)?;
   Ok(process.services.clone())
  })();
  if result.is_err(){self.mark_failed(&binding);let confirmed=process.as_mut().is_none_or(Process::stop);if confirmed{process.take();}}
  result
 }
 fn reserve(&self,slot:&Arc<Slot>)->Result<()>{
  let mut slots=self.slots.lock().map_err(|_|unavailable())?;
  self.accepting()?;
  if slots.contains_key(&slot.binding.plugin_id){return Err(HostError::new(ErrorCode::Conflict,"Node plugin already has a runtime reservation"));}
  self.quota.reserve(&slot.binding)?;
  slots.insert(slot.binding.plugin_id.clone(),Arc::clone(slot));Ok(())
 }
 fn slot(&self,binding:&Binding)->Result<Arc<Slot>>{
  self.slots.lock().map_err(|_|unavailable())?.get(&binding.plugin_id).filter(|slot|slot.binding.instance_id==binding.instance_id && slot.binding.revision==binding.revision).cloned().ok_or_else(||HostError::new(ErrorCode::PluginDisabled,"Node instance is no longer registered"))
 }
 fn remove(&self,binding:&Binding)->Result<()>{let mut slots=self.slots.lock().map_err(|_|unavailable())?;if slots.get(&binding.plugin_id).is_some_and(|slot|slot.binding.instance_id==binding.instance_id && slot.binding.revision==binding.revision){slots.remove(&binding.plugin_id);self.quota.release(binding)?;}Ok(())}
 fn mark_failed(&self,binding:&Binding){if let Ok(mut lifecycle)=self.lifecycle.lock(){if lifecycle.authorize(&binding.plugin_id,&binding.instance_id,None).is_ok() && lifecycle.failed(&binding.plugin_id,&binding.instance_id).is_ok(){self.runtime_notifier.changed();}}}
 fn accepting(&self)->Result<()>{if self.closing.load(Ordering::Acquire){Err(HostError::new(ErrorCode::PluginDisabled,"Node supervisor is shutting down"))}else{Ok(())}}
 fn revoke(&self,binding:&Binding)->Result<()>{let mut lifecycle=self.lifecycle.lock().map_err(|_|unavailable())?;if lifecycle.authorize(&binding.plugin_id,&binding.instance_id,None).is_ok(){lifecycle.request_stop(&binding.plugin_id,&binding.instance_id)?;}Ok(())}
 
 fn invoke_cancellable(&self,binding:&Binding,service:&str,method:&str,params:Value,deadline:Deadline,cancelled:Option<&dyn Fn()->bool>,delegated:Option<&super::delegation::Handler<'_>>,ticket:Option<&super::cancellation::Ticket>)->Result<Reply>{
  deadline.check()?;
  self.accepting()?;
  let slot=self.slot(binding)?;
  slot.pending.fetch_update(Ordering::AcqRel,Ordering::Acquire,|count|
   (count < MAX_PENDING_CALLS).then_some(count + 1)).map_err(|_|busy())?;
  let _reservation=CallReservation(&slot.pending);
  let process=loop{
   deadline.check()?;
   self.accepting()?;
   if cancelled.is_some_and(|check|check()){
    return Err(HostError::new(ErrorCode::Cancelled,"Remote call was cancelled before dispatch"));
   }
   match slot.process.try_read(){
    Ok(process)=>break process,
    Err(TryLockError::WouldBlock)=>thread::sleep(deadline.remaining().min(Duration::from_millis(5))),
    Err(TryLockError::Poisoned(_))=>return Err(unavailable()),
   }
  };
  let process=process.as_ref().ok_or_else(unavailable)?;
  let result=process.invoke_cancellable(service,method,params,deadline,cancelled,delegated,ticket);
  if process.protocol_failed(){self.mark_failed(binding);}
  result
 }
 
 
 pub(crate) fn invoke_for_scope(&self,access:&super::access::Access,params:Value,deadline:Deadline,ticket:&super::cancellation::Ticket,scope:&super::delegation::Scope)->Result<Reply>{
  let deadline=access.deadline(deadline);scope.validate(access)?;ticket.check()?;access.check()?;let cancelled=||ticket.cancelled() || access.check().is_err();
  let delegated=|request:&crate::models::plugin_host::Request,deadline|{let check=||{ticket.check()?;access.check()};check()?;if request.method=="operations.progress"{ticket.progress(request.params.clone())?;check()?;return Ok(Value::Null);}let cancelled=ticket.cancel_flag();let captured=access.clone();let control=crate::plugin_host::storage::sqlite::Control::checked(deadline,move||{if cancelled.load(Ordering::Acquire){return Err(HostError::new(ErrorCode::Cancelled,"Remote call was cancelled"));}captured.check()});let value=scope.read_controlled(self.host_api.as_ref().ok_or_else(unavailable)?,access,request,deadline,&check,&control)?;check()?;Ok(value)};
  let reply=self.invoke_cancellable(&access.binding,&access.service,&access.method,params,deadline,Some(&cancelled),Some(&delegated),Some(ticket))?;ticket.check()?;access.check()?;Ok(reply)
 }
 // Callers revoke business first. Busy cleanup remains reserved for the next
 // reap; quota is released only after the owned process tree reports empty.
 pub(crate) fn stop(&self,binding:&Binding)->Result<bool>{
  let slot=self.slot(binding)?;
  let mut process=match slot.process.try_write(){Ok(process)=>process,Err(TryLockError::WouldBlock)=>{self.revoke(binding)?;return Ok(false);},Err(_)=>return Err(unavailable())};
  if let Some(process)=process.as_mut(){process.begin_cleanup();}
  self.revoke(binding)?;
  if let Some(process)=process.as_mut(){let _=process.shutdown(Deadline::after(Duration::from_secs(1)));}
  if process.as_mut().is_some_and(|process|!process.stop()){return Ok(false);}
  process.take();self.remove(binding)?;
  self.lifecycle.lock().map_err(|_|unavailable())?.stopped(&binding.plugin_id,&binding.instance_id)?;self.runtime_notifier.changed();Ok(true)
 }
 pub(crate) fn published(&self){self.runtime_notifier.changed();}
 pub(crate) fn stop_all(&self)->Result<usize>{
  let bindings:Vec<_>=self.slots.lock().map_err(|_|unavailable())?.values().map(|slot|slot.binding.clone()).collect();
  for binding in &bindings{self.revoke(binding)?;}
  let mut stopped=0;
  for binding in bindings{if self.stop(&binding)?{stopped+=1;}}
  Ok(stopped)
 }
 pub(crate) fn reap(&self)->Result<usize>{
  let slots:Vec<_>=self.slots.lock().map_err(|_|unavailable())?.values().cloned().collect();let mut removed=0;
  for slot in slots{
   let unhealthy=match slot.process.try_write(){Ok(mut process)=>process.as_mut().is_none_or(|process|!process.healthy()),Err(TryLockError::WouldBlock)=>false,Err(_)=>{self.mark_failed(&slot.binding);continue;}};
   if unhealthy{self.mark_failed(&slot.binding);match self.stop(&slot.binding){Ok(true)=>removed+=1,Ok(false)=>(),Err(error) if error.code==ErrorCode::PluginDisabled=>(),Err(error)=>return Err(error)}}
  }Ok(removed)
 }
 pub(crate) fn begin_shutdown(&self){
  self.closing.store(true,Ordering::Release);
  let slots=match self.slots.lock(){Ok(slots)=>slots.values().cloned().collect::<Vec<_>>(),Err(_)=>return};
  for slot in &slots{if let Ok(mut process)=slot.process.try_write(){if let Some(process)=process.as_mut(){process.begin_cleanup();}}}
  // Revoke every runtime before waiting on any individual process tree.
  if let Ok(mut lifecycle)=self.lifecycle.lock(){for slot in &slots{let binding=&slot.binding;if lifecycle.authorize(&binding.plugin_id,&binding.instance_id,None).is_ok(){let _=lifecycle.request_stop(&binding.plugin_id,&binding.instance_id);}}}
 }
 pub(crate) fn shutdown(&self){self.begin_shutdown();let slots=match self.slots.lock(){Ok(slots)=>slots.values().cloned().collect::<Vec<_>>(),Err(_)=>return};for slot in slots{let _=self.stop(&slot.binding);}}
}

