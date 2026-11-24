use super::{gateway::Binding,lifecycle::Lifecycle,requests::{authorized_all,authorized_instance,Deadline}};
use crate::models::plugin_host::{desktop_presentation::{Content,Clock,Read},ErrorCode,HostError,Request,Result};
use serde_json::{json,Value};
use std::sync::{Arc,Mutex};
#[derive(Debug)]
struct Snapshot {version:String,content:Arc<Content>,clock:Option<Clock>}
#[derive(Debug,Default)]
pub(crate) struct Presentation(Mutex<Option<Snapshot>>);
impl Presentation {pub(crate) fn clear(&self){if let Ok(mut state)=self.0.lock(){*state=None;}}}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Desktop presentation is unavailable")}
fn valid_version(value:&str)->bool{uuid::Uuid::parse_str(value).is_ok()}

pub(crate) fn dispatch_checked(lifecycle:&Mutex<Lifecycle>,binding:&Binding,request:&Request,deadline:Deadline,check:impl Fn()->Result<()>)->Result<Value>{
 check()?;
 let read=request.method=="desktop.presentation.read";
 let permission=if read{"desktop.presentation.read"}else{"desktop.presentation.write"};
 authorized_all(lifecycle,binding,&[permission],||{check()?;deadline.check()})?;
 let mut read_publisher=None;
 let output=match request.method.as_str(){
  "desktop.presentation.content"=>{
   let content:Content=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid desktop content"))?;content.validate()?;
   let content=Arc::new(content);let version=uuid::Uuid::new_v4().to_string();
   authorized_instance(lifecycle,binding,&[permission],|instance|{let mut state=instance.presentation.0.lock().map_err(|_|unavailable())?;check()?;deadline.check()?;*state=Some(Snapshot{version:version.clone(),content,clock:None});Ok(())})?;
   json!({"version":version})
  },
  "desktop.presentation.clock"=>{
   let clock:Clock=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid desktop clock"))?;
   if !valid_version(&clock.version) || clock.sequence>9_007_199_254_740_991{return Err(HostError::invalid("Invalid desktop clock identity"));}
   authorized_instance(lifecycle,binding,&[permission],|instance|{
    check()?;deadline.check()?;let mut state=instance.presentation.0.lock().map_err(|_|unavailable())?;check()?;deadline.check()?;let state=state.as_mut().ok_or_else(unavailable)?;
    if state.version!=clock.version || state.clock.as_ref().is_some_and(|old|old.sequence>=clock.sequence){return Err(HostError::new(ErrorCode::Conflict,"Desktop clock is stale"));}state.clock=Some(clock);Ok(())
   })?;Value::Null
  },
  "desktop.presentation.read"=>{
   let input:Read=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid desktop presentation cursor"))?;
   if input.after_version.as_ref().is_some_and(|value|!valid_version(value)){return Err(HostError::invalid("Invalid desktop presentation cursor"));}
   let snapshot={
    let lifecycle=lifecycle.lock().map_err(|_|unavailable())?;let receiver=lifecycle.authorize(&binding.plugin_id,&binding.instance_id,Some(permission))?;
    if receiver.revision!=binding.revision{return Err(HostError::new(ErrorCode::PluginDisabled,"Desktop revision changed"));}check()?;deadline.check()?;
    let publisher=lifecycle.snapshot().into_iter().find(|item|item.plugin_id=="mono.playback");
    if let Some(publisher)=publisher.filter(|item|lifecycle.authorize(&item.plugin_id,&item.instance_id,Some("desktop.presentation.write")).is_ok()){
     read_publisher=Some(Binding{plugin_id:publisher.plugin_id.clone(),instance_id:publisher.instance_id.clone(),revision:publisher.revision.clone()});
     let state=publisher.presentation.0.lock().map_err(|_|unavailable())?;
     state.as_ref().map(|state|(state.version.clone(),if input.after_version.as_ref()==Some(&state.version){None}else{Some(Arc::clone(&state.content))},state.clock.clone()))
    }else{None}
   };
   if let Some((version,content,clock))=snapshot{
    let mut value=json!({"version":version,"clock":clock});if let Some(content)=content{value["content"]=serde_json::to_value(content.as_ref()).map_err(|_|unavailable())?;}value
   }else{Value::Null}
  },
  _=>return Err(HostError::new(ErrorCode::NotFound,"Unknown desktop presentation method")),
 };
 authorized_all(lifecycle,binding,&[permission],||{check()?;deadline.check()?;Ok(())})?;
 if let Some(publisher)=read_publisher {if authorized_all(lifecycle,&publisher,&["desktop.presentation.write"],||{check()?;deadline.check()}).is_err(){return Ok(Value::Null);}}
 Ok(output)
}


