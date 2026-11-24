use super::access::Access;
use crate::{models::plugin_host::{ErrorCode,HostError,Result,music_provider::{Resource,SourceIdentity}},plugin_host::gateway::Binding};
use serde_json::{json,Value};
use std::{collections::BTreeMap,time::{Duration,Instant},sync::{Arc,atomic::{AtomicBool,Ordering}}};
struct Reference{access:Access,module:String,resource:Resource,expires:Instant,lease:Arc<AtomicBool>}
impl Drop for Reference{fn drop(&mut self){self.lease.store(false,Ordering::Release);}}
#[derive(Default)]pub(crate) struct Resources{entries:BTreeMap<String,Reference>}
fn same(left:&Binding,right:&Binding)->bool{left.plugin_id==right.plugin_id && left.instance_id==right.instance_id && left.revision==right.revision}
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Resource reference is not authorized")}
impl Resources{
 fn prune(&mut self,now:Instant){self.entries.retain(|_,entry|entry.expires>now && entry.access.check().is_ok());}
 
 pub(crate) fn issue_at(&mut self,access:&Access,module:&str,params:&Value,value:Value,started:Instant)->Result<Value>{
  let now=Instant::now();
  access.check()?;super::music::validate("resolve",params,false)?;super::music::validate("resolve",&value,true)?;self.prune(now);
  if access.method!="resolve" || !access.allows_resource(){return Err(denied());}
  if self.entries.len()>=256 || self.entries.values().filter(|entry|same(&entry.access.consumer_binding,&access.consumer_binding)).count()>=16{return Err(HostError::new(ErrorCode::Conflict,"Resource reference capacity is exhausted"));}
  let resource:Resource=serde_json::from_value(value).map_err(|_|HostError::invalid("Invalid provider resource"))?;let id=uuid::Uuid::new_v4().to_string();let track=params["trackId"].as_str().unwrap().to_string();let quality=params["qualityId"].as_str().unwrap().to_string();
  // Count from native dispatch, never extend provider lifetime by transport or
  // host queue time. Millisecond truncation is deliberately conservative.
  let expires=started+Duration::from_millis(resource.valid_for_ms.into());let remaining=expires.saturating_duration_since(now).as_millis();if remaining==0{return Err(HostError::new(ErrorCode::ServiceUnavailable,"Provider resource expired during resolution"));}
  let origin=SourceIdentity{plugin_id:access.binding.plugin_id.clone(),instance_id:access.binding.instance_id.clone(),revision:access.binding.revision.clone(),module_id:access.provider_module.clone(),service_id:access.service.clone(),track_id:track,quality_id:quality};let reply=json!({"referenceId":id,"validForMs":remaining,"source":origin});
  access.check()?;self.entries.insert(id,Reference{access:access.clone(),module:module.into(),expires,resource,lease:Arc::new(AtomicBool::new(true))});Ok(reply)
 }
 // Native adapters consume this only after their separate playback/download
 // permission check. A live reference alone never grants media IO.
 
 pub(crate) fn release(&mut self,consumer:&Binding,module:&str,id:&str)->Result<()>{
  if !self.entries.get(id).is_some_and(|entry|same(&entry.access.consumer_binding,consumer) && entry.module==module){return Err(denied());}self.entries.remove(id);Ok(())
 }
 pub(crate) fn reader(&mut self,consumer:&Binding,module:&str,id:&str)->Result<(Access,String)>{self.prune(Instant::now());let entry=self.entries.get(id).filter(|entry|same(&entry.access.consumer_binding,consumer) && entry.module==module).ok_or_else(denied)?;let access=entry.access.resource_reader(Arc::downgrade(&entry.lease),entry.expires);access.check()?;Ok((access,entry.resource.resource_id.clone()))}

}

