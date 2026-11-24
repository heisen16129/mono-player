use crate::{models::plugin_host::{ErrorCode,HostError,Result,operations::{OperationProgress,OperationState,OperationStatus}},plugin_host::gateway::Binding};
use serde_json::Value;
use std::{collections::BTreeMap,sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
type Key=(String,String,String,String,String);
struct State{phase:OperationState,progress:Option<OperationProgress>}
pub(crate) struct Record{cancelled:Arc<AtomicBool>,state:Mutex<State>,finished:AtomicBool,persistent:Option<super::durable::Writer>}
struct Entry{handle:String,record:Arc<Record>,completed:Option<Instant>}
#[derive(Default)]pub(crate) struct History{entries:BTreeMap<Key,Entry>}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Operation receipts are unavailable")}
fn key(binding:&Binding,module:&str,id:&str)->Key{(binding.plugin_id.clone(),binding.instance_id.clone(),binding.revision.clone(),module.into(),id.into())}
impl Record{
 pub(crate) fn new(cancelled:Arc<AtomicBool>)->Self{Self{cancelled,state:Mutex::new(State{phase:OperationState::Queued,progress:None}),finished:AtomicBool::new(false),persistent:None}}
 pub(crate) fn with_writer(cancelled:Arc<AtomicBool>,persistent:Option<super::durable::Writer>)->Self{Self{persistent,..Self::new(cancelled)}}
 fn snapshot(&self,state:&State)->OperationStatus{OperationStatus{operation_id:String::new(),state:state.phase,cancel_requested:self.cancelled.load(Ordering::Acquire),finished:self.finished.load(Ordering::Acquire),progress:state.progress}}
 fn persist(&self,state:&State)->Result<()>{if let Some(writer)=&self.persistent{writer.update(&self.snapshot(state))?;}Ok(())}
 pub(crate) fn cancel(&self)->Result<()>{self.cancelled.store(true,Ordering::Release);Ok(())}
 pub(crate) fn attempted(&self)->Result<()>{
  let mut state=self.state.lock().map_err(|_|unavailable())?;if self.cancelled.load(Ordering::Acquire){return Err(HostError::new(ErrorCode::Cancelled,"Operation was cancelled before dispatch"));}
  if state.phase!=OperationState::Queued{return Err(HostError::new(ErrorCode::Conflict,"Operation has already been dispatched"));}if let Some(writer)=&self.persistent{writer.issue()?;}state.phase=OperationState::Dispatched;if self.cancelled.load(Ordering::Acquire){return Err(HostError::new(ErrorCode::Cancelled,"Operation was cancelled during dispatch preparation"));}Ok(())
 }
 pub(crate) fn returned(&self,ok:bool)->Result<()>{let mut state=self.state.lock().map_err(|_|unavailable())?;if state.phase==OperationState::Dispatched{state.phase=if ok{OperationState::Succeeded}else{OperationState::Failed};self.persist(&state)?;}Ok(())}
 pub(crate) fn progress(&self,value:Value)->Result<()>{
  let progress:OperationProgress=serde_json::from_value(value).map_err(|_|HostError::invalid("Invalid operation progress"))?;
  let mut state=self.state.lock().map_err(|_|unavailable())?;
  if self.cancelled.load(Ordering::Acquire){return Err(HostError::new(ErrorCode::Cancelled,"Operation was cancelled"));}
  if state.phase!=OperationState::Dispatched || progress.total==0 || progress.total>1_000_000 || progress.completed>progress.total || state.progress.is_some_and(|old|old.total!=progress.total || old.completed>progress.completed){return Err(HostError::invalid("Invalid operation progress"));}
  let previous=state.progress;state.progress=Some(progress);if let Err(error)=self.persist(&state){state.progress=previous;return Err(error);}Ok(())
 }
 pub(crate) fn finish(&self){if let Ok(mut state)=self.state.lock(){state.phase=match state.phase{OperationState::Queued=>if self.cancelled.load(Ordering::Acquire){OperationState::Cancelled}else{OperationState::Rejected},OperationState::Dispatched=>OperationState::Unknown,phase=>phase};self.finished.store(true,Ordering::Release);if self.persistent.is_some() && state.phase!=OperationState::Rejected && state.phase!=OperationState::Cancelled{if self.persist(&state).is_err(){eprintln!("[plugin-host] durable operation outcome could not be stored");}}}}
 fn status(&self,id:&str)->Result<Value>{let state=self.state.try_lock().map_err(|_|HostError::new(ErrorCode::Conflict,"Operation receipt is busy"))?;serde_json::to_value(OperationStatus{operation_id:id.into(),state:state.phase,cancel_requested:self.cancelled.load(Ordering::Acquire),finished:self.finished.load(Ordering::Acquire),progress:state.progress}).map_err(|_|unavailable())}
}
impl History{
 fn prune(&mut self,now:Instant){self.entries.retain(|_,entry|entry.completed.is_none_or(|completed|now.saturating_duration_since(completed)<Duration::from_secs(300)));}
 pub(crate) fn start(&mut self,binding:&Binding,module:&str,handle:&str,id:&str,cancelled:Arc<AtomicBool>,persistent:Option<super::durable::Writer>)->Result<Arc<Record>>{
  if uuid::Uuid::parse_str(id).is_err() || id.len()!=36 || !id.bytes().all(|v|v.is_ascii_digit() || matches!(v,b'a'..=b'f'|b'-')){return Err(HostError::invalid("Invalid operation identifier"));}
  self.prune(Instant::now());let key=key(binding,module,id);
  if self.entries.contains_key(&key) || self.entries.len()>=256 || self.entries.keys().filter(|key|key.1==binding.instance_id).count()>=32{return Err(HostError::new(ErrorCode::Conflict,"Operation identifier is already recorded or receipt capacity is exhausted"));}
  let record=Arc::new(Record::with_writer(cancelled,persistent));self.entries.insert(key,Entry{handle:handle.into(),record:Arc::clone(&record),completed:None});Ok(record)
 }
 pub(crate) fn complete(&mut self,binding:&Binding,module:&str,id:&str){if let Some(entry)=self.entries.get_mut(&key(binding,module,id)){entry.completed=Some(Instant::now());}}
 pub(crate) fn status(&mut self,binding:&Binding,module:&str,handle:&str,id:&str)->Result<Value>{
  self.prune(Instant::now());let entry=self.entries.get(&key(binding,module,id)).filter(|entry|entry.handle==handle).ok_or_else(||HostError::new(ErrorCode::PermissionDenied,"Operation receipt is not owned by this caller"))?;entry.record.status(id)
 }
}

