use super::{environment,executable,process::{Notify,Session},registry::{Admission,Owner,Registry},spec::{Fault,Result,SpawnRequest},native::Process};
use std::{collections::BTreeMap,sync::{atomic::{AtomicBool,Ordering},Arc,Mutex},thread,time::{Duration,Instant}};
use serde_json::Value;
use crate::plugin_host::storage_files::TaskFiles;

type Alive=Arc<dyn Fn()->bool+Send+Sync>;
pub(super) struct Slot {pub owner:Owner,pub alive:Alive,pub deadline:Instant,pub result:Mutex<Option<Result<Arc<Session>>>>,pub restart:Mutex<Option<super::restart::Plan>>}
#[derive(Default)]
pub(super) struct State {pub ledger:Registry,pub slots:BTreeMap<String,Arc<Slot>>,pub waiters:BTreeMap<Owner,usize>}
#[derive(Default)]
pub(crate) struct Service {pub(super) state:Mutex<State>,pub(super) stopping:AtomicBool}
pub(super) fn fault(reason:&'static str,message:&'static str)->Fault {Fault {reason,message}}

impl Service {
    pub(super) fn spawn(self:&Arc<Self>,owner:Owner,request:SpawnRequest,alive:Alive,notify:Notify,check:impl Fn()->Result<()>)->Result<Arc<Session>> {
        self.spawn_mode(owner,request,alive,notify,None,None,check)
    }
    pub(super) fn spawn_mode(self:&Arc<Self>,owner:Owner,request:SpawnRequest,alive:Alive,notify:Notify,pipes:Option<Arc<Mutex<Option<super::worker::Streams>>>>,plugin_memory_mib:Option<(usize,usize)>,check:impl Fn()->Result<()>)->Result<Arc<Session>> {
        check()?;
        if self.stopping.load(Ordering::Acquire){return Err(fault("permission-denied","Process host is shutting down"));}
        let weak=Arc::downgrade(self);let consumer_alive=alive;
        let alive:Alive=Arc::new(move||consumer_alive() && weak.upgrade().is_some_and(|service|!service.stopping.load(Ordering::Acquire)));
        let (id,slot,new)={
            let mut state=self.state.lock().unwrap();
            match state.ledger.admit(&owner,&request,cfg!(windows))? {
                Admission::Existing(id)=>{let slot=state.slots.get(&id).cloned().ok_or_else(||fault("already-released","Process record was released"))?;(id,slot,false)},
                Admission::New(id)=>{
                    let restart=request.restart.clone().map(|policy|super::restart::Plan::new(policy,request.clone(),notify.clone()));
                    let slot=Arc::new(Slot {owner,alive,deadline:Instant::now()+Duration::from_millis(request.startup_timeout_ms),result:Mutex::new(None),restart:Mutex::new(restart)});
                    state.slots.insert(id.clone(),slot.clone());(id,slot,true)
                }
            }
        };
        if new {
            crate::plugin_host::runtime_log::write("info", "subprocess", format_args!("[subprocess] {}",serde_json::json!({"event":"spawn","owner":slot.owner.plugin_id,"instance":slot.owner.instance_id,"requestId":request.request_id,"processId":id,"executable":request.spec.executable,"cwd":request.spec.cwd})));
            let service=self.clone();let creating=slot.clone();let created_id=id.clone();
            let started=thread::Builder::new().name("mono-subprocess-create".into()).spawn(move||{
                let result=(||{
                    let allowed=||{
                        if !(creating.alive)(){return Err(fault("permission-denied","Process owner was revoked"));}
                        if Instant::now()>=creating.deadline{return Err(fault("startup-timeout","Process startup budget expired"));}
                        Ok(())
                    };
                    allowed()?;
                    let env=environment::merge(&request.spec.env_mode,&request.spec.env,std::env::vars_os().filter_map(|(key,value)|Some((key.into_string().ok()?,value.into_string().ok()?))),cfg!(windows))?;
                    let executable=executable::resolve(&request.spec.executable,&env)?;
                    let mut spec=request.spec;
                    let files=TaskFiles::read_scope(std::path::PathBuf::from(&spec.cwd)).map_err(|_|fault("invalid-spec","Working directory is unavailable"))?;
                    if !files.inspect(std::path::Path::new(&spec.cwd)).map_err(|_|fault("invalid-spec","Working directory is unavailable"))?.is_dir(){return Err(fault("invalid-spec","Working directory must be a directory"));}
                    spec.cwd=files.canonicalize(std::path::Path::new(&spec.cwd)).map_err(|_|fault("invalid-spec","Working directory is unavailable"))?.to_str().ok_or_else(||fault("invalid-spec","Working directory must be Unicode"))?.into();
                    allowed()?;
                    let mut native=if pipes.is_some(){
                        let mut transport=spec.clone();transport.stdout=super::spec::OutputPolicy::Collect{max_retained_bytes:1};transport.stderr=transport.stdout.clone();
                        Process::spawn_worker(&executable,&transport,&env,plugin_memory_mib,allowed)?
                    }else{Process::spawn(&executable,&spec,&env,allowed)?};
                    if let Some(pipes)=&pipes {
                        let input=native.stdin.take().ok_or_else(||fault("spawn-failed","Worker input pipe missing"))?;
                        let output=native.stdout.take().ok_or_else(||fault("spawn-failed","Worker output pipe missing"))?;
                        let errors=native.stderr.take().ok_or_else(||fault("spawn-failed","Worker error pipe missing"))?;
                        super::native::blocking(&input,true)?;super::native::blocking(&output,false)?;super::native::blocking(&errors,false)?;
                        *pipes.lock().unwrap()=Some(super::worker::Streams{input,output,errors});
                    }
                    let session=Session::start(created_id.clone(),native,&spec,creating.alive.clone(),notify);
                    if let Some(plan)=creating.restart.lock().unwrap().as_ref(){session.restart_state(plan.snapshot("running"));}
                    if pipes.is_some(){session.claim()?;}
                    Ok(session)
                })();
                service.settle(&created_id,&creating,result);
            });
            if started.is_err(){self.settle(&id,&slot,Err(fault("spawn-failed","Cannot start process creation task")));}
        }
        // Cancelling a caller only leaves this wait; the registered creation continues.
        loop {
            check()?;
            if let Some(result)=slot.result.lock().unwrap().as_ref(){return result.clone();}
            if Instant::now()>=slot.deadline{return Err(fault("startup-timeout","Process startup budget expired"));}
            thread::sleep(Duration::from_millis(2));
        }
    }
    fn settle(&self,id:&str,slot:&Slot,result:Result<Arc<Session>>) {
        crate::plugin_host::runtime_log::write(if result.is_ok() { "info" } else { "error" }, "subprocess", format_args!("[subprocess] {}",serde_json::json!({"event":"spawn-result","owner":slot.owner.plugin_id,"instance":slot.owner.instance_id,"processId":id,"ok":result.is_ok(),"reason":result.as_ref().err().map(|error|error.reason)})));
        let mut state=self.state.lock().unwrap();
        match &result {
            Ok(session)=>{let _=state.ledger.running(&slot.owner,id);if !(slot.alive)(){session.schedule_terminate(Duration::from_millis(100));}},
            Err(error)=>{let _=state.ledger.failed(&slot.owner,id,error.clone(),Instant::now());},
        }
        *slot.result.lock().unwrap()=Some(result);
    }
    pub(super) fn get(&self,owner:&Owner,id:&str)->Result<Arc<Session>> {
        let state=self.state.lock().unwrap();
        if state.ledger.released(owner,id){return Err(fault("already-released","Process result was released"));}
        let slot=state.slots.get(id).filter(|slot|&slot.owner==owner).ok_or_else(||fault("process-not-found","Unknown process reference"))?;
        let result=slot.result.lock().unwrap();result.as_ref().cloned().unwrap_or_else(||Err(fault("unknown-state","Process creation is pending")))
    }
    pub(super) fn release(&self,owner:&Owner,id:&str)->Result<()> {
        self.cancel_restart(owner,id)?;
        let mut state=self.state.lock().unwrap();
        if state.ledger.released(owner,id){return Ok(());}
        let slot=state.slots.get(id).filter(|slot|&slot.owner==owner).cloned().ok_or_else(||fault("process-not-found","Unknown process reference"))?;
        if slot.restart.lock().unwrap().as_ref().is_some_and(|plan|plan.creating){return Err(fault("tree-not-exited","Process restart creation is still pending"));}
        let session=slot.result.lock().unwrap().as_ref().cloned().ok_or_else(||fault("unknown-state","Process creation is pending"))??;
        session.release()?;state.ledger.completed(owner,id,Instant::now())?;state.ledger.release(owner,id)?;
        *slot.result.lock().unwrap()=Some(Err(fault("already-released","Process result was released")));Ok(())
    }
    pub(super) fn wait(&self,owner:&Owner,session:&Session,tree:bool,check:impl Fn()->Result<()>)->Result<Value> {
        {
            let mut state=self.state.lock().unwrap();
            if state.waiters.get(owner).copied().unwrap_or(0)>=32 || state.waiters.values().sum::<usize>()>=256{return Err(fault("quota-exceeded","waiters"));}
            *state.waiters.entry(owner.clone()).or_default()+=1;
        }
        struct Waiting<'a>(&'a Service,Owner);
        impl Drop for Waiting<'_>{fn drop(&mut self){let mut state=self.0.state.lock().unwrap();if let Some(count)=state.waiters.get_mut(&self.1){*count-=1;if *count==0{state.waiters.remove(&self.1);}}}}
        let _waiting=Waiting(self,owner.clone());
        loop {
            check()?;self.get(owner,&session.id)?;let state=session.state();
            if tree && state["treeStatus"]=="unknown" {return Err(fault("unknown-state","Cannot observe process tree"));}
            if if tree {state["treeExited"]==true}else{state["phase"]=="exited"}{return Ok(state);}
            thread::sleep(Duration::from_millis(5));
        }
    }
}

















































































