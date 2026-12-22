use super::access::Access;
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::gateway::Binding};
use serde_json::{json,Value};
use std::collections::{BTreeMap,VecDeque};

type Sink=std::sync::Arc<dyn Fn(Value)+Send+Sync>;
const MAX_SUBSCRIPTIONS:usize=128;
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Delivery {
 Default,
 Latest,
 Coalesce,
 Retain,
}
struct Subscription{push_id:String,consumer:Binding,module:String,handle:Option<String>,topic:String,access:Access,sequence:u64,acknowledged:u64,queue:VecDeque<Value>,sink:Option<Sink>,activated:bool,sent:bool,requires_ack:bool,band_count:Option<u16>}
impl Drop for Subscription{fn drop(&mut self){if self.activated{if let Some(sink)=&self.sink{sink(json!({"type":"mono.remote.event-end","session":self.consumer.instance_id,"subscriptionId":self.push_id,"error":{"code":"PLUGIN_DISABLED","message":"Remote event subscription ended"}}));}}}}
#[derive(Default)]pub(crate) struct Events{subscriptions:BTreeMap<String,Subscription>,sinks:BTreeMap<(String,String),Sink>}
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Remote event subscription is not authorized")}
fn full()->HostError{HostError::new(ErrorCode::Conflict,"Remote event capacity is exhausted")}
fn same(a:&Binding,b:&Binding)->bool{a.plugin_id==b.plugin_id && a.instance_id==b.instance_id && a.revision==b.revision}
fn acknowledge(s:&mut Subscription,ack:Option<u64>)->Result<()>{
 if let Some(ack)=ack{if ack>s.acknowledged{if s.queue.front().and_then(|v|v["sequence"].as_u64())!=Some(ack){return Err(HostError::invalid("Invalid remote event acknowledgement"));}s.queue.pop_front();s.acknowledged=ack;}}
 Ok(())
}
fn deliver(id:&str,s:&mut Subscription){
 if !s.activated || s.sent || s.access.check().is_err(){return;}
 while let (Some(sink),Some(event))=(&s.sink,s.queue.front()){
  s.sent=s.requires_ack;
  sink(json!({"type":"mono.remote.event","session":s.consumer.instance_id,"subscriptionId":id,"sequence":event["sequence"],"data":event["data"]}));
  if s.requires_ack{break;}
  s.queue.pop_front();
 }
}
impl Events{
 pub(crate) fn bind_sink(&mut self,consumer:&Binding,module:&str,sink:Sink){self.sinks.insert((consumer.instance_id.clone(),module.into()),sink);}
 pub(crate) fn activate(&mut self,consumer:&Binding,module:&str,id:&str)->Result<()>{let s=self.subscriptions.get_mut(id).filter(|s|same(&s.consumer,consumer)&&s.module==module).ok_or_else(denied)?;s.access.check()?;if s.sink.is_none(){return Err(HostError::new(ErrorCode::Unsupported,"Push transport unavailable"));}s.activated=true;deliver(id,s);Ok(())}

 pub(crate) fn prune(&mut self){self.subscriptions.retain(|_,s|s.access.check().is_ok());}
 pub(crate) fn release(&mut self,handle:&str){self.subscriptions.retain(|_,s|s.handle.as_deref()!=Some(handle));}
 pub(crate) fn subscribe(&mut self,consumer:&Binding,module:&str,handle:Option<&str>,topic:&str,access:Access,id:String,defer_activation:bool,band_count:Option<u16>)->Result<Value>{
  self.prune();access.check()?;
  let spectrum = access.service == crate::plugin_host::playback_remote::SERVICE
    && access.binding.plugin_id == crate::plugin_host::playback_remote::ID && topic == "spectrum";
  if (spectrum && !matches!(band_count, Some(1..=128))) || (!spectrum && band_count.is_some()) {
   return Err(HostError::invalid("bandCount must be 1–128 and is only accepted by playback spectrum"));
  }
  if self.subscriptions.len()>=MAX_SUBSCRIPTIONS || self.subscriptions.values().filter(|s|same(&s.consumer,consumer)).count()>=16{return Err(full());}
  let requires_ack = !matches!(
   (access.binding.plugin_id.as_str(), access.service.as_str(), topic),
   (crate::plugin_host::playback_remote::ID, crate::plugin_host::playback_remote::SERVICE, "state" | "audioFrame" | "spectrum" | "playbackStatusChanged")
    | (crate::plugin_host::library_remote::ID, crate::plugin_host::library_remote::SERVICE, "recentChanged" | "scanProgress")
    | (crate::plugin_host::downloads_remote::ID, crate::plugin_host::downloads_remote::SERVICE, "progress")
  );
  if self.subscriptions.contains_key(&id){return Err(HostError::new(ErrorCode::Conflict,"Subscription ID is already in use"));}
  let sink=self.sinks.remove(&(consumer.instance_id.clone(),module.into()))
   .ok_or_else(||HostError::new(ErrorCode::Unsupported,"Push transport unavailable"))?;
  self.subscriptions.insert(id.clone(),Subscription{push_id:id.clone(),consumer:consumer.clone(),module:module.into(),handle:handle.map(str::to_owned),topic:topic.into(),access,sequence:0,acknowledged:0,queue:VecDeque::new(),sink:Some(sink),activated:!defer_activation,sent:false,requires_ack,band_count});
  Ok(json!({"subscriptionId":id,"requiresAck":requires_ack}))
 }
 pub(crate) fn acknowledge(&mut self,consumer:&Binding,module:&str,id:&str,sequence:u64)->Result<()>{
  let s=self.subscriptions.get_mut(id).filter(|s|same(&s.consumer,consumer) && s.module==module).ok_or_else(denied)?;
  s.access.check()?;if !s.requires_ack || sequence<=s.acknowledged{return Ok(());}acknowledge(s,Some(sequence))?;s.sent=false;deliver(id,s);Ok(())
 }
 pub(crate) fn unsubscribe(&mut self,consumer:&Binding,module:&str,id:&str)->Result<()>{
  if !self.subscriptions.get(id).is_some_and(|s|same(&s.consumer,consumer) && s.module==module){return Err(denied());}self.subscriptions.remove(id);Ok(())
 }
 /// Process events are scoped by authenticated owner, not a payload filter.
 pub(crate) fn clear_owned_process(&mut self,provider:&Binding,consumer:&Binding,service:&str,process:&str){
  for s in self.subscriptions.values_mut().filter(|s|same(&s.access.binding,provider) && same(&s.consumer,consumer) && s.access.service==service){
   let mut index=if s.sent{1}else{0};
   while index<s.queue.len(){if s.queue[index]["data"]["processId"]==process{s.queue.remove(index);}else{index+=1;}}
  }
 }
 pub(crate) fn emit_owned(&mut self,provider:&Binding,consumer:&Binding,service:&str,topic:&str,data:&Value)->Result<Value>{
  self.prune();let mut delivered=0;
  for (id,s) in self.subscriptions.iter_mut().filter(|(_,s)|same(&s.access.binding,provider) && same(&s.consumer,consumer) && s.access.service==service && s.topic==topic){
   if s.sequence>=9_007_199_254_740_991{return Err(full());}
   if topic=="stateChanged" {
    let mut index=1;while index<s.queue.len(){if s.queue[index]["data"]["processId"]==data["processId"]{s.queue.remove(index);}else{index+=1;}}
   }
   // Preserve the in-flight head so acknowledgements still refer to its sequence.
   while s.queue.len()>1 && (s.queue.len()>=64 || s.queue.iter().map(|frame|frame.to_string().len()).sum::<usize>()+data.to_string().len()>262_144){s.queue.remove(1);}
   s.sequence+=1;s.queue.push_back(json!({"sequence":s.sequence,"data":data}));deliver(id,s);delivered+=1;
  }
  Ok(json!({"delivered":delivered}))
 }
 pub(crate) fn spectrum_band_counts(&mut self,provider:&Binding,service:&str)->std::collections::BTreeSet<u16>{
  self.prune();
  self.subscriptions.values().filter(|s|s.activated && same(&s.access.binding,provider) && s.access.service==service && s.topic=="spectrum").filter_map(|s|s.band_count).collect()
 }
 pub(crate) fn publish(&mut self,provider:&Binding,service:&str,topic:&str,data:&Value,delivery:Delivery)->Result<Value>{
  self.publish_selected(provider,service,topic,data,delivery,None)
 }
 pub(crate) fn publish_selected(&mut self,provider:&Binding,service:&str,topic:&str,data:&Value,delivery:Delivery,band_count:Option<u16>)->Result<Value>{
  self.prune();
  let preserve_retained = matches!(delivery, Delivery::Coalesce | Delivery::Retain);
  let matches=|s:&&mut Subscription|same(&s.access.binding,provider) && s.access.service==service && s.topic==topic && s.band_count==band_count;
  // Preflight every recipient: overflow must never partially publish an event.
  if self.subscriptions.values_mut().filter(matches).any(|s|{
   let queued = if preserve_retained { s.queue.iter().filter(|frame| frame["retained"] == true).count() } else { s.queue.len() };
   (delivery != Delivery::Latest && queued>=16) || s.sequence>=9_007_199_254_740_991
  }){return Err(full());}
  let mut delivered=0;
  for (id,s) in self.subscriptions.iter_mut().filter(|(_,s)|same(&s.access.binding,provider) && s.access.service==service && s.topic==topic && s.band_count==band_count){
   // Never replace the unacknowledged head: the consumer may already have it.
   if preserve_retained {
    let mut index = 0;
    s.queue.retain(|frame| {
     let keep = (index == 0 && s.sent) || frame["retained"] == true;
     index += 1;
     keep
    });
   }
   else if !s.requires_ack{s.queue.clear();}
   else if delivery == Delivery::Latest{while s.queue.len()>1{s.queue.pop_back();}}
   s.sequence+=1;s.queue.push_back(json!({"sequence":s.sequence,"data":data,"retained":delivery == Delivery::Retain}));deliver(id,s);delivered+=1;
  }
  Ok(json!({"delivered":delivered}))
 }
}
