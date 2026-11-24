//! Opt-in restart supervision. A reservation stays active across generations.
use super::{process::{Notify,Session},service::{Service,Slot,fault},spec::{SpawnRequest,Result},environment,executable,native::Process};
use serde::{Serialize,Deserialize};
use serde_json::json;
use std::{sync::Arc,time::{Duration,Instant},thread};

#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Policy {
    pub mode:Mode,pub max_retries:u32,pub initial_delay_ms:u64,pub max_delay_ms:u64,pub reset_after_ms:u64,
}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
pub(crate) enum Mode{#[serde(rename="on-failure")]OnFailure}
impl Policy {
    pub(super) fn validate(&self)->Result<()>{
        if !(1..=100).contains(&self.max_retries) || !(100..=60_000).contains(&self.initial_delay_ms)
            || self.max_delay_ms<self.initial_delay_ms || self.max_delay_ms>300_000
            || !(1000..=86_400_000).contains(&self.reset_after_ms){return Err(fault("invalid-spec","Invalid restart policy"));}Ok(())
    }
    pub(super) fn delay(&self,attempt:u32)->Duration{Duration::from_millis(self.initial_delay_ms.saturating_mul(1u64.checked_shl(attempt.min(63)).unwrap_or(u64::MAX)).min(self.max_delay_ms))}
}
pub(super) struct Plan {
    policy:Policy,request:SpawnRequest,notify:Notify,
    pub creating:bool,pub stopped:bool,
    attempts:u32,generation:u32,due:Option<Instant>,ran:bool,cleaning:bool,
}
impl Plan {
    pub(super) fn new(policy:Policy,request:SpawnRequest,notify:Notify)->Self{Self{policy,request,notify,creating:false,stopped:false,attempts:0,generation:1,due:None,ran:true,cleaning:false}}
    pub(super) fn snapshot(&self,status:&str)->serde_json::Value{json!({"status":status,"generation":self.generation,"attempts":self.attempts,"retryInMs":self.due.map(|due|due.saturating_duration_since(Instant::now()).as_millis() as u64)})}
}
impl Service {
    pub(super) fn cancel_restart(&self,owner:&super::registry::Owner,id:&str)->Result<()>{
        let slot=self.state.lock().unwrap().slots.get(id).filter(|slot|&slot.owner==owner).cloned();
        // Released references remain idempotently releasable.
        if let Some(slot)=slot{
            let value={let mut guard=slot.restart.lock().unwrap();guard.as_mut().map(|plan|{plan.stopped=true;plan.due=None;plan.snapshot("stopped")})};
            let session=slot.result.lock().unwrap().as_ref().and_then(|result|result.as_ref().ok()).cloned();
            if let (Some(value),Some(session))=(value,session){session.restart_state(value);}
        }
        Ok(())
    }
    pub(super) fn restart_pending(&self,owner:&super::registry::Owner,id:&str)->bool{
        let slot=self.state.lock().unwrap().slots.get(id).filter(|slot|&slot.owner==owner).cloned();
        slot.is_some_and(|slot|slot.restart.lock().unwrap().as_ref().is_some_and(|plan|plan.creating))
    }
    pub(super) fn restart_tick(self:&Arc<Self>,id:&str,slot:&Arc<Slot>,session:&Arc<Session>)->bool{
        let state=session.state();let mut guard=slot.restart.lock().unwrap();let Some(plan)=guard.as_mut()else{return false;};
        if !(slot.alive)() || (state["terminationRequested"]==true && !plan.cleaning){plan.stopped=true;plan.due=None;}
        if plan.creating{return true;}
        if plan.stopped{return false;}
        if state["treeStatus"]=="unknown"{plan.stopped=true;let value=plan.snapshot("stopped");drop(guard);session.restart_state(value);return false;}
        let failed=state["signal"].is_string() || state["exitCode"].as_i64().is_some_and(|code|code!=0);
        if !session.complete(){
            if session.claimed() && failed && !plan.cleaning{plan.cleaning=true;session.schedule_terminate(Duration::from_millis(plan.request.spec.grace_ms.saturating_add(100)));}
            return true;
        }
        if !session.claimed(){plan.stopped=true;return false;}
        if !failed{plan.stopped=true;let value=plan.snapshot("stopped");drop(guard);session.restart_state(value);return false;}
        if plan.due.is_none(){
            if plan.ran && state["elapsedMs"].as_u64().unwrap_or(0)>=plan.policy.reset_after_ms{plan.attempts=0;}plan.ran=false;
            if plan.attempts>=plan.policy.max_retries{plan.stopped=true;let value=plan.snapshot("exhausted");drop(guard);session.restart_state(value);return false;}
            plan.due=Some(Instant::now()+plan.policy.delay(plan.attempts));
            let value=plan.snapshot("waiting");drop(guard);session.restart_state(value);return true;
        }
        if Instant::now()<plan.due.unwrap(){return true;}
        plan.due=None;plan.creating=true;plan.attempts+=1;plan.generation+=1;
        let request=plan.request.clone();let generation=plan.generation;let notify=plan.notify.clone();let value=plan.snapshot("starting");
        drop(guard);session.retire_generation();session.restart_state(value);
        let service=self.clone();let slot=slot.clone();let id=id.to_string();let failed_slot=slot.clone();let failed_session=session.clone();
        let launched=thread::Builder::new().name("mono-subprocess-restart".into()).spawn(move||{
            let deadline=Instant::now()+Duration::from_millis(request.startup_timeout_ms);
            let allowed=||{
                if !(slot.alive)() || slot.restart.lock().unwrap().as_ref().is_none_or(|plan|plan.stopped){return Err(fault("permission-denied","Process restart was cancelled"));}
                if Instant::now()>=deadline{return Err(fault("startup-timeout","Process restart startup budget expired"));}Ok(())
            };
            let result=(||{
                allowed()?;
                let env=environment::merge(&request.spec.env_mode,&request.spec.env,std::env::vars_os().filter_map(|(key,value)|Some((key.into_string().ok()?,value.into_string().ok()?))),cfg!(windows))?;
                let executable=executable::resolve(&request.spec.executable,&env)?;
                let files=crate::plugin_host::storage_files::TaskFiles::read_scope(std::path::PathBuf::from(&request.spec.cwd)).map_err(|_|fault("invalid-spec","Restart working directory is unavailable"))?;
                if !files.inspect(std::path::Path::new(&request.spec.cwd)).map_err(|_|fault("invalid-spec","Restart working directory is unavailable"))?.is_dir(){return Err(fault("invalid-spec","Restart working directory must be a directory"));}
                let native=Process::spawn(&executable,&request.spec,&env,allowed)?;
                let tagged:Notify=Arc::new(move|topic,mut data|{data["generation"]=json!(generation);notify(topic,data);});
                let next=Session::start(id.clone(),native,&request.spec,slot.alive.clone(),tagged);next.set_generation(generation);next.claim()?;Ok(next)
            })();
            let mut plan=slot.restart.lock().unwrap();let plan=plan.as_mut().unwrap();
            match result{
                Ok(next)=>{
                    if plan.stopped || !(slot.alive)(){next.schedule_terminate(Duration::ZERO);}
                    plan.ran=true;
                    plan.cleaning=false;
                    *slot.result.lock().unwrap()=Some(Ok(next.clone()));
                    let value=plan.snapshot(if plan.stopped{"stopped"}else{"running"});next.restart_state(value);
                },
                Err(error)=>{
                    eprintln!("[subprocess] {}",json!({"event":"restart-failed","processId":id,"generation":generation,"reason":error.reason}));
                    // Failed creation consumes an attempt; keep the last exit for diagnosis.
                    plan.ran=false;
                },
            }
            plan.creating=false;drop(service);
        });
        if launched.is_err(){let value={let mut guard=failed_slot.restart.lock().unwrap();let plan=guard.as_mut().unwrap();plan.creating=false;plan.stopped=true;plan.snapshot("exhausted")};failed_session.restart_state(value);}
        true
    }
}

// Host workers own protocol pipes. The service supervises their restart timing;
// their adapter performs the handshake and publishes new pipes under its lock.
pub(crate) fn watch(policy:Policy,alive:impl Fn()->bool+Send+'static,failed:impl Fn()->Option<bool>+Send+'static,restart:impl Fn()->std::result::Result<(),String>+Send+'static)->std::result::Result<(),String>{
    policy.validate().map_err(|error|error.message.to_string())?;
    thread::Builder::new().name("mono-worker-restart".into()).spawn(move||{
        let task=uuid::Uuid::new_v4().to_string();let mut attempts=0;let mut generation=1;let mut due=None;let mut healthy=Instant::now();
        while alive(){
            match failed(){
                None=>{},
                Some(false)=>{due=None;if healthy.elapsed()>=Duration::from_millis(policy.reset_after_ms){attempts=0;}},
                Some(true)=>{
                    if due.is_none(){
                        if attempts>=policy.max_retries{eprintln!("[subprocess] {}",json!({"event":"restart-exhausted","taskId":task,"generation":generation,"attempts":attempts}));break;}
                        due=Some(Instant::now()+policy.delay(attempts));
                    }
                    if due.is_some_and(|at|Instant::now()>=at){
                        if !alive(){break;}attempts+=1;generation+=1;due=None;
                        let result=restart();healthy=Instant::now();
                        eprintln!("[subprocess] {}",json!({"event":"worker-restart","taskId":task,"generation":generation,"attempt":attempts,"ok":result.is_ok(),"error":result.err()}));
                    }
                }
            }
            thread::sleep(Duration::from_millis(50));
        }
    }).map(|_|()).map_err(|error|error.to_string())
}
































































