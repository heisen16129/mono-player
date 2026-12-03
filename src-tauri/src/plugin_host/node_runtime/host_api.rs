use super::admission::EXECUTE;
use crate::{models::plugin_host::{DesiredState,ErrorCode,HostError,Request,Result},plugin_host::{configuration,gateway::Binding,lifecycle::Lifecycle,requests::Deadline,storage}};
use serde_json::Value;

use std::{sync::{Arc,Mutex,OnceLock,TryLockError,Weak,atomic::Ordering},thread,time::Duration};

pub(crate) type EventSink=Arc<dyn Fn(Value)+Send+Sync>;
pub(crate) type Gateway=Arc<dyn Fn(&Binding,&str,&Request,Deadline,EventSink)->Result<Value>+Send+Sync>;
pub(crate) struct OwnData{gateway:OnceLock<Gateway>,lifecycle:Weak<Mutex<Lifecycle>>,events:Weak<Mutex<super::registry::Registry>>,domains:Option<storage::domain::WeakDomains>,
 }
fn locked_checked<T,R>(target:&Weak<Mutex<T>>,deadline:Deadline,check:impl Fn()->Result<()>,operation:impl FnOnce(&T)->Result<R>)->Result<R>{let target=target.upgrade().ok_or_else(unavailable)?;loop{deadline.check()?;check()?;match target.try_lock(){Ok(guard)=>return operation(&guard),Err(TryLockError::WouldBlock)=>thread::sleep(Duration::from_millis(1)),Err(_)=>return Err(unavailable())}}
}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Node host unavailable")}
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Node host access denied")}
fn locked<T,R>(target:&Weak<Mutex<T>>,deadline:Deadline,read:impl FnOnce(&T)->Result<R>)->Result<R>{locked_checked(target,deadline,||Ok(()),read)}
impl OwnData{
 pub(crate) fn bind_gateway(&self,gateway:Gateway){let _=self.gateway.set(gateway);}
 pub(crate) fn read_module(&self,binding:&Binding,module:&str,request:&Request,deadline:Deadline,sink:EventSink)->Result<Value>{
  if !request.method.starts_with("services."){return self.read(binding,request,deadline);}
  self.authorize(binding,EXECUTE,deadline)?;
  let value=self.gateway.get().ok_or_else(unavailable)?(binding,module,request,deadline,sink)?;
  self.authorize(binding,EXECUTE,deadline)?;Ok(value)
 }

 
 pub(crate) fn with_events(lifecycle:&Arc<Mutex<Lifecycle>>,events:&Arc<Mutex<super::registry::Registry>>,domains:Option<&storage::domain::Domains>)->Self{Self{events:Arc::downgrade(events),..Self::with_domains(lifecycle,domains)}}
 pub(crate) fn with_domains(lifecycle:&Arc<Mutex<Lifecycle>>,domains:Option<&storage::domain::Domains>)->Self{Self{gateway:OnceLock::new(),lifecycle:Arc::downgrade(lifecycle),events:Weak::new(),domains:domains.map(|engine|engine.downgrade())}}
 pub(crate) fn read_consumer_controlled(&self,provider:&Binding,consumer:&Binding,request:&Request,deadline:Deadline,check:&dyn Fn()->Result<()>,control:&storage::sqlite::Control)->Result<Value>{
  let authorize=||locked_checked(&self.lifecycle,deadline,check,|life|{
   let source=life.authorize(&provider.plugin_id,&provider.instance_id,Some(EXECUTE))?;if !source.host_owned || source.revision!=provider.revision{return Err(denied());}
   let instance=life.authorize(&consumer.plugin_id,&consumer.instance_id,Some("storage.read"))?;if instance.revision!=consumer.revision{return Err(denied());}Ok(())
  });
  authorize()?;
  let domains=self.domains.as_ref().and_then(|domains|domains.upgrade()).ok_or_else(unavailable)?;
  let value=storage::dispatch_native(&domains,consumer,request,crate::models::sqlite_domain::RecordRuntime::Delegated{provider:provider.clone()},control,true)?;
  authorize()?;Ok(value)
 }
 fn authorize(&self,binding:&Binding,permission:&str,deadline:Deadline)->Result<()>{
  locked(&self.lifecycle,deadline,|lifecycle|{
   let instance=lifecycle.authorize(&binding.plugin_id,&binding.instance_id,Some(EXECUTE))?;
   if !instance.host_owned || instance.revision!=binding.revision{return Err(denied());}
   lifecycle.authorize(&binding.plugin_id,&binding.instance_id,Some(permission))?;Ok(())
  })
 }
 // Authenticated own-namespace data only; consumer delegation remains read-only.
 pub(crate) fn read(&self,binding:&Binding,request:&Request,deadline:Deadline)->Result<Value>{
  if request.method=="events.publish"{return self.publish(binding,request,deadline);}
  let permission=match request.method.as_str(){"config.get"=>"config.read","storage.domain.get"|"storage.kv.get"|"storage.kv.list"|"storage.kv.changes"=>"storage.read","storage.kv.set"|"storage.kv.delete"=>"storage.write",_=>return Err(HostError::new(ErrorCode::Unsupported,"Node host data method is not supported"))};
  self.authorize(binding,permission,deadline)?;
  let lease=locked(&self.lifecycle,deadline,|life|Ok(life.authorize(&binding.plugin_id,&binding.instance_id,Some(permission))?.lease()))?;
  let engine=self.domains.as_ref().and_then(|domain|domain.upgrade()).ok_or_else(unavailable)?;
  let control=storage::sqlite::Control::checked(deadline,move||if lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)){Ok(())}else{Err(HostError::new(ErrorCode::PluginDisabled,"Node instance was revoked"))});
  let value=if request.method=="config.get"{configuration::runtime::dispatch(&engine,binding,request,crate::models::plugin_host::config::ConfigRuntime::Node,&control)?}else{storage::dispatch_native(&engine,binding,request,crate::models::sqlite_domain::RecordRuntime::Node,&control,true)?};
  self.authorize(binding,permission,deadline)?;Ok(value)
 }
 fn publish(&self,binding:&Binding,request:&Request,deadline:Deadline)->Result<Value>{
  #[derive(serde::Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Publish{service_id:String,topic:String,data:Value}
  let params:Publish=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid remote event"))?;
  self.authorize(binding,EXECUTE,deadline)?;
  let domains=self.domains.as_ref().and_then(|domains|domains.upgrade()).ok_or_else(unavailable)?;
  let package=storage::domain::package_catalog::get_wait(&domains,&binding.plugin_id,&storage::sqlite::Control::new(deadline))?.ok_or_else(denied)?;
  if package.desired!=DesiredState::Enabled || package.revision!=binding.revision || !package.grants.iter().any(|p|p==EXECUTE){return Err(denied());}
  let events=self.events.upgrade().ok_or_else(unavailable)?;
  loop{deadline.check()?;self.authorize(binding,EXECUTE,deadline)?;match events.try_lock(){Ok(mut registry)=>{return registry.emit(binding,&params.service_id,&params.topic,&params.data);},Err(TryLockError::WouldBlock)=>thread::sleep(Duration::from_millis(1)),Err(_)=>return Err(unavailable())}}
 }
}

