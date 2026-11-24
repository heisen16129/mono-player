use super::{environment,executable,process::Notify,registry::Owner,service::Service,spec::{EnvironmentMode,Fault,SpawnRequest}};
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{gateway::Binding,lifecycle::Lifecycle,remote::{native::{CallContext,Methods},registry::{Policies,Registry}}}};
use serde_json::{json,Value};
use std::{collections::BTreeMap,sync::{Arc,Mutex},thread,time::{Duration,Instant}};
use base64::{engine::general_purpose::STANDARD,Engine};
const ID:&str="mono.subprocess";

pub(super) fn error(fault:Fault)->HostError {
    let code=match fault.reason {
        "invalid-spec"=>ErrorCode::InvalidArgument,"permission-denied"=>ErrorCode::PermissionDenied,
        "process-not-found"|"already-released"|"executable-not-found"=>ErrorCode::NotFound,
        "request-conflict"|"quota-exceeded"|"tree-not-exited"|"output-not-drained"=>ErrorCode::Conflict,
        "cancelled"=>ErrorCode::Cancelled,_=>ErrorCode::ServiceUnavailable,
    };
    let mut error=HostError::new(code,fault.message);
    if fault.reason=="permission-denied"{eprintln!("[subprocess] permission-denied");}
    error.details=Some(json!({"reason":fault.reason}));
    if fault.reason=="quota-exceeded"{error.details.as_mut().unwrap()["resource"]=json!(fault.message);}
    error
}
fn check(context:&CallContext<'_>)->super::spec::Result<()> {
    context.check().map_err(|error|Fault {reason:match error.code {
        ErrorCode::Cancelled=>"cancelled",ErrorCode::PermissionDenied|ErrorCode::PluginDisabled=>"permission-denied",_=>"deadline-exceeded",
    },message:"Process request is no longer active"})
}
fn invalid()->HostError {error(Fault {reason:"invalid-spec",message:"Invalid process request"})}

pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,service:Arc<Service>,events:std::sync::Weak<Mutex<Registry>>)->Result<Binding> {
    let descriptor:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/subprocess-remote.json")).expect("compiled subprocess contract");
    let names=[("resolveExecutable","subprocess.resolve"),("spawn","subprocess.spawn"),("claim","subprocess.spawn"),
        ("write","subprocess.control"),("closeStdin","subprocess.control"),("readOutput","subprocess.read"),
        ("getState","subprocess.read"),("wait","subprocess.read"),("waitForTree","subprocess.read"),
        ("terminate","subprocess.control"),("release","subprocess.control")];
    let policies:Policies=[(ID.into(),names.iter().map(|(name,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into();
    let implementations:Methods=[(ID.into(),names.into_iter().map(|(method,_)|{
        let service=service.clone();let events=events.clone();
        let implementation:crate::plugin_host::remote::native::Method=Arc::new(move|params,context|dispatch(&service,&events,method,params,context));
        (method.into(),implementation)
    }).collect())].into();
    let event_policies:Policies=[(ID.into(),["stateChanged","output"].into_iter().map(|name|(name.into(),vec!["services.subscribe".into(),"subprocess.read".into()])).collect())].into();
    crate::plugin_host::remote::builtin::mount(db,life,registry,include_bytes!("manifest.json"),&json!([descriptor]),&policies,&event_policies,implementations)
}

pub(crate) fn dispatch(service:&Arc<Service>,events:&std::sync::Weak<Mutex<Registry>>,method:&str,params:Value,context:&CallContext<'_>)->Result<Value> {
    context.check()?;
    let consumer=context.access.consumer_binding.clone();let owner=Owner {plugin_id:consumer.plugin_id.clone(),instance_id:consumer.instance_id.clone()};
    if method=="resolveExecutable" {
        let mode:EnvironmentMode=serde_json::from_value(params["envMode"].clone()).map_err(|_|invalid())?;
        let overrides:BTreeMap<String,Option<String>>=serde_json::from_value(params["env"].clone()).map_err(|_|invalid())?;
        if overrides.len()>256 || params.to_string().len()>65_536{return Err(invalid());}
        let env=environment::merge(&mode,&overrides,std::env::vars_os().filter_map(|(key,value)|Some((key.into_string().ok()?,value.into_string().ok()?))),cfg!(windows)).map_err(error)?;
        let executable=executable::resolve(params["command"].as_str().ok_or_else(invalid)?,&env).map_err(error)?;context.check()?;
        return Ok(json!({"executable":executable.to_str().ok_or_else(invalid)?}));
    }
    if method=="spawn" {
        let request:SpawnRequest=serde_json::from_value(params).map_err(|_|invalid())?;
        let access=context.access.clone();let alive=Arc::new(move||access.check().is_ok());
        let provider=context.access.binding.clone();let events=events.clone();
        let released=std::sync::atomic::AtomicBool::new(false);
        let generation=std::sync::atomic::AtomicU64::new(1);
        let notify:Notify=Arc::new(move|topic,data|{
            use std::sync::atomic::Ordering;
            if let Some(current)=data["generation"].as_u64(){if current<generation.fetch_max(current,Ordering::AcqRel){return;}}
            if topic=="released"{released.store(true,Ordering::Release);}
            if let Some(events)=events.upgrade(){if let Ok(mut events)=events.lock(){
                if topic=="released"{if let Some(id)=data["processId"].as_str(){events.clear_owned_process_events(&provider,&consumer,ID,id);}}
                else if !released.load(Ordering::Acquire){let _=events.emit_owned_rust(&provider,&consumer,ID,topic,&data);}
            }}
        });
        let session=service.spawn(owner,request,alive,notify,||check(context)).map_err(error)?;
        return Ok(session.state());
    }
    let id=params["processId"].as_str().ok_or_else(invalid)?;
    if let Some(generation)=params["generation"].as_u64(){if service.get(&owner,id).map_err(error)?.generation() as u64!=generation{return Err(error(Fault{reason:"request-conflict",message:"Process generation has changed"}));}}
    if method=="release" {service.release(&owner,id).map_err(error)?;return Ok(Value::Null);}
    let session=service.get(&owner,id).map_err(error)?;
    match method {
        "claim"=>session.claim().map_err(error),
        "getState"=>Ok(session.state()),
        "closeStdin"=>{session.close_stdin().map_err(error)?;Ok(Value::Null)},
        "readOutput"=>session.read(params["stream"].as_str().ok_or_else(invalid)?,params["offset"].as_u64().ok_or_else(invalid)?,params["maxReadBytes"].as_u64().ok_or_else(invalid)? as usize).map_err(error),
        "write"=>{
            let encoded=params["dataBase64"].as_str().ok_or_else(invalid)?;
            if encoded.len()>87_384{return Err(invalid());}
            let bytes=STANDARD.decode(encoded).map_err(|_|invalid())?;
            // Leave response time inside the outer Remote deadline so the
            // partially written prefix can reach the caller before it expires.
            let stop_at=Instant::now()+context.deadline.remaining().saturating_sub(Duration::from_millis(100));
            session.write(bytes,||{check(context)?;if Instant::now()>=stop_at{Err(Fault{reason:"deadline-exceeded",message:"Process input write deadline expired"})}else{Ok(())}}).map(|size|json!({"bytesWritten":size})).map_err(|(fault,written)|{
                let mut failure=error(fault);failure.details.as_mut().unwrap()["bytesWritten"]=json!(written);failure
            })
        },
        "wait"|"waitForTree"=>service.wait(&owner,&session,method=="waitForTree",||check(context)).map_err(error),
        "terminate"=>{
            service.cancel_restart(&owner,id).map_err(error)?;
            let milliseconds=params["deadlineMs"].as_u64().filter(|v|(100..=10_000).contains(v)).ok_or_else(invalid)?;
            let budget=Duration::from_millis(milliseconds).min(context.deadline.remaining());let deadline=Instant::now()+budget;
            session.schedule_terminate(budget);
            loop {
                context.access.check()?;context.ticket.check()?;
                let current=service.get(&owner,id).map_err(error)?;current.schedule_terminate(budget);
                let state=current.state();if state["treeExited"]==true && !service.restart_pending(&owner,id){return Ok(state);}
                if Instant::now()>=deadline {
                    session.schedule_terminate(Duration::ZERO);
                    let mut failure=error(Fault {reason:"cleanup-timeout",message:"Process tree cleanup deadline expired"});
                    failure.details.as_mut().unwrap()["state"]=state;return Err(failure);
                }
                thread::sleep(Duration::from_millis(2));
            }
        },
        _=>Err(invalid()),
    }
}
