use super::{gateway::Binding,lifecycle::{Instance,Lifecycle}};
use crate::models::plugin_host::{desktop_actions::Send,ErrorCode,HostError,Request,Result};
use serde_json::{json,Value};
use std::{collections::VecDeque,sync::Mutex,time::{Duration,Instant}};

#[derive(Debug)]
struct Envelope {id:String,sender:Binding,permission:&'static str,action:Value,expires:Instant}
#[derive(Debug,Default)]
pub(crate) struct Mailbox(Mutex<VecDeque<Envelope>>);
const CAPACITY:usize=64;
const TTL:Duration=Duration::from_secs(5);
fn authorize<'a>(lifecycle:&'a Lifecycle,binding:&Binding,permission:&str)->Result<&'a Instance>{
    let instance=lifecycle.authorize(&binding.plugin_id,&binding.instance_id,Some(permission))?;
    if instance.revision!=binding.revision{return Err(HostError::new(ErrorCode::PluginDisabled,"Desktop action revision changed"));}Ok(instance)
}
fn sender_active(lifecycle:&Lifecycle,envelope:&Envelope)->bool{
    Instant::now()<envelope.expires && authorize(lifecycle,&envelope.sender,envelope.permission).is_ok()
}
impl Mailbox {
    pub(crate) fn clear(&self){if let Ok(mut queue)=self.0.lock(){queue.clear();}}
}

pub(crate) fn dispatch_checked(lifecycle:&Lifecycle,binding:&Binding,request:&Request,check:impl Fn()->Result<()>)->Result<Value>{
    check()?;
    match request.method.as_str(){
        "desktop.actions.send"=>{
            authorize(lifecycle,binding,"desktop.actions.send")?;
            let input:Send=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid desktop action"))?;
            let receiver=lifecycle.snapshot().into_iter().find(|instance|instance.plugin_id=="mono.playback")
                .ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Desktop action receiver is unavailable"))?;
            lifecycle.authorize(&receiver.plugin_id,&receiver.instance_id,Some("desktop.actions.receive"))?;
            let mut queue=receiver.desktop_actions.0.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Desktop action queue is unavailable"))?;
            queue.retain(|item|sender_active(lifecycle,item));
            if queue.len()>=CAPACITY{return Err(HostError::new(ErrorCode::Conflict,"Desktop action queue is full"));}
            let id=uuid::Uuid::new_v4().to_string();
            check()?;
            queue.push_back(Envelope{id:id.clone(),sender:binding.clone(),permission:"desktop.actions.send",action:serde_json::to_value(input.action).map_err(|_|HostError::invalid("Invalid desktop action"))?,expires:Instant::now()+TTL});
            Ok(json!({"actionId":id}))
        },
        "desktop.actions.take"=>{
            let receiver=authorize(lifecycle,binding,"desktop.actions.receive")?;
            if !request.params.as_object().is_some_and(|params|params.is_empty()){return Err(HostError::invalid("Desktop action receive accepts no parameters"));}
            let mut queue=receiver.desktop_actions.0.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Desktop action queue is unavailable"))?;
            loop{
                check()?;
                let Some(item)=queue.pop_front() else{break;};
                if !sender_active(lifecycle,&item){continue;}
                return Ok(json!({"id":item.id,"action":item.action,"validForMs":item.expires.saturating_duration_since(Instant::now()).as_millis() as u64}));
            }Ok(Value::Null)
        },
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown desktop action method")),
    }
}

pub(crate) fn send_card(lifecycle:&Lifecycle,binding:&Binding,action:Value,check:impl Fn()->Result<()>)->Result<()> {
    authorize(lifecycle,binding,"playback.control")?;
    if action=="ready" || action=="close" {return Err(HostError::invalid("Invalid card playback action"));}
    let input:Send=serde_json::from_value(json!({"action":action})).map_err(|_|HostError::invalid("Invalid card playback action"))?;
    let receiver=lifecycle.snapshot().into_iter().find(|instance|instance.plugin_id=="mono.playback").ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Playback is unavailable"))?;
    lifecycle.authorize(&receiver.plugin_id,&receiver.instance_id,Some("desktop.actions.receive"))?;
    let mut queue=receiver.desktop_actions.0.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Desktop action queue unavailable"))?;
    queue.retain(|item|sender_active(lifecycle,item));if queue.len()>=CAPACITY{return Err(HostError::new(ErrorCode::Conflict,"Desktop action queue full"));}
    check()?;queue.push_back(Envelope{id:uuid::Uuid::new_v4().to_string(),sender:binding.clone(),permission:"playback.control",action:serde_json::to_value(input.action).map_err(|_|HostError::invalid("Invalid action"))?,expires:Instant::now()+TTL});Ok(())
}


