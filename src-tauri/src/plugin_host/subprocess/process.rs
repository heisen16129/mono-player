//! One owned process session. Pipes and the exit observer do not hold registry locks.
use super::{output::Output, spec::{effective_grace, Fault, OutputPolicy, Result, SpawnSpec}, native::{self,Process},Exit};
use serde_json::{json,Value};
use std::{collections::VecDeque,fs::File,sync::{Arc,Mutex,Weak},thread,time::{Duration,Instant,SystemTime,UNIX_EPOCH}};

pub(super) type Notify=Arc<dyn Fn(&str,Value)+Send+Sync>;
struct Stream { policy:OutputPolicy, output:Option<Output> }
impl Stream {
    fn new(policy:&OutputPolicy)->Self {
        Self {policy:policy.clone(),output:match policy {OutputPolicy::Collect{max_retained_bytes}=>Some(Output::new(*max_retained_bytes)),_=>None}}
    }
    fn stats(&self)->Value {
        self.output.as_ref().map_or_else(||json!({"mode":match self.policy {OutputPolicy::Inherit{}=>"inherit",_=>"ignore"},"totalBytes":0,"retainedFrom":0,"eof":true}),Output::stats)
    }
}
struct Inner {
    process:Process,stdout:Stream,stderr:Stream,
    claimed:bool,claim_expired:bool,termination_requested:bool,
    kill_at:Option<Instant>,killed:bool,exit:Option<(Exit,Instant,u64)>,
    tree_status:&'static str,io_error:Option<Fault>,released:bool,
    input:VecDeque<Arc<Mutex<Input>>>,input_bytes:usize,
    kill_started:Option<Instant>,kill_attempts:usize,quarantined:bool,
}
struct Input {bytes:Vec<u8>,written:usize,cancelled:bool,result:Option<Result<usize>>}
pub(super) struct Session {
    pub id:String,started:Instant,wall_started:u64,grace_ms:u64,
    inner:Mutex<Inner>,notify:Notify,
    restart:Mutex<Option<Value>>,
    generation:std::sync::atomic::AtomicU32,
}
fn wall()->u64 {SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis().min(9_007_199_254_740_991) as u64}
fn failed(reason:&'static str,message:&'static str)->Fault {Fault {reason,message}}
fn signal_name(signal:i32)->String {
    match signal {1=>"SIGHUP".into(),2=>"SIGINT".into(),3=>"SIGQUIT".into(),6=>"SIGABRT".into(),9=>"SIGKILL".into(),11=>"SIGSEGV".into(),13=>"SIGPIPE".into(),14=>"SIGALRM".into(),15=>"SIGTERM".into(),other=>format!("SIG{other}")}
}

impl Session {
    pub(super) fn start(id:String,mut process:Process,spec:&SpawnSpec,alive:Arc<dyn Fn()->bool+Send+Sync>,notify:Notify)->Arc<Self> {
        let stdout=process.stdout.take();let stderr=process.stderr.take();
        let session=Arc::new(Self {id,started:Instant::now(),wall_started:wall(),grace_ms:spec.grace_ms,notify,
            restart:Mutex::new(None),generation:std::sync::atomic::AtomicU32::new(1),inner:Mutex::new(Inner {process,stdout:Stream::new(&spec.stdout),stderr:Stream::new(&spec.stderr),claimed:false,
            claim_expired:false,termination_requested:false,kill_at:None,killed:false,exit:None,tree_status:"active",io_error:None,released:false,input:VecDeque::new(),input_bytes:0,kill_started:None,kill_attempts:0,quarantined:false})});
        if let Some(file)=stdout {pump(Arc::downgrade(&session),file,false);}
        if let Some(file)=stderr {pump(Arc::downgrade(&session),file,true);}
        if session.inner.lock().unwrap().process.stdin.is_some(){input_pump(Arc::downgrade(&session));}
        let weak=Arc::downgrade(&session);
        thread::spawn(move||{
            let mut previous=Value::Null;
            loop {
                let Some(session)=weak.upgrade() else{break;};
                if !alive() {session.schedule_terminate(Duration::from_millis(100));}
                let state=session.observe();
                let mut key=state.clone();key.as_object_mut().unwrap().remove("elapsedMs");
                if key!=previous {(session.notify)("stateChanged",state);previous=key;}
                let done=session.complete() || session.inner.lock().unwrap().quarantined;
                if done {
                    let state=session.state();let mut key=state.clone();key.as_object_mut().unwrap().remove("elapsedMs");
                    if key!=previous {(session.notify)("stateChanged",state);}
                }
                drop(session);
                if done {break;}thread::sleep(Duration::from_millis(10));
            }
        });
        session
    }
    pub(super) fn claim(&self)->Result<Value> {self.claim_at(Instant::now())}
    fn claim_at(&self,now:Instant)->Result<Value> {
        {
            let mut inner=self.inner.lock().unwrap();
            if inner.released {return Err(failed("already-released","Process result was released"));}
            let complete=inner.tree_status=="exited" && inner.stdout.stats()["eof"]==true && inner.stderr.stats()["eof"]==true;
            if inner.claim_expired || (!inner.claimed && now.saturating_duration_since(self.started)>=Duration::from_secs(30) && !complete) {
                inner.claim_expired=true;drop(inner);self.schedule_terminate(Duration::ZERO);return Err(failed("claim-expired","Process claim deadline has elapsed"));
            }
            inner.claimed=true;
        }
        Ok(self.state())
    }
    pub(super) fn observe(&self)->Value {
        {
            let mut inner=self.inner.lock().unwrap();let now=Instant::now();
            if inner.exit.is_none() {
                match inner.process.exit_status() {
                    Ok(Some(status))=>{eprintln!("[subprocess] {}",json!({"event":"exited","processId":self.id,"exitCode":status.code,"signal":status.signal}));inner.exit=Some((status,now,wall()));inner.process.stdin.take();},
                    Err(error)=>{inner.io_error=Some(error);inner.tree_status="unknown";},_=>{}
                }
            }
            inner.tree_status=match inner.process.active_processes(){Ok(0)=>"exited",Ok(_)=>"active",Err(error)=>{
                if inner.tree_status!="unknown"{eprintln!("[subprocess] {}",json!({"event":"tree-unobservable","processId":self.id,"reason":error.reason}));}
                "unknown"
            }};
            let complete=inner.tree_status=="exited" && inner.stdout.stats()["eof"]==true && inner.stderr.stats()["eof"]==true;
            if inner.io_error.is_some() && !complete {
                inner.termination_requested=true;inner.process.stdin.take();
                if inner.kill_at.is_none(){inner.kill_at=Some(now);}
                if inner.tree_status=="exited" {
                    eprintln!("[subprocess] {}",json!({"event":"cleanup-unconfirmed","processId":self.id,"reason":inner.io_error.as_ref().map(|error|error.reason)}));
                    inner.tree_status="unknown";inner.quarantined=true;
                }
            }
            if !inner.claimed && !inner.termination_requested && !complete && self.started.elapsed()>=Duration::from_secs(30) {
                inner.claim_expired=true;inner.termination_requested=true;inner.process.stdin.take();let _=inner.process.soft_terminate();inner.kill_at=Some(now);
            }
            if inner.kill_at.is_some_and(|at|now>=at) && !inner.killed && inner.tree_status!="exited" {
                let began=*inner.kill_started.get_or_insert(now);
                if inner.kill_attempts<4 {
                    inner.kill_attempts+=1;
                    if let Err(error)=inner.process.kill(){inner.io_error=Some(error);}
                    if inner.kill_attempts<4 {inner.kill_at=Some(began+Duration::from_secs([1,2,4][inner.kill_attempts-1]));}
                    else{inner.killed=true;}
                }
                if now.saturating_duration_since(began)>=Duration::from_secs(4) && inner.tree_status!="exited" {
                    inner.tree_status="unknown";inner.quarantined=true;
                }
            }
        }
        self.state()
    }
    pub(super) fn state(&self)->Value {
        let inner=self.inner.lock().unwrap();
        let elapsed=inner.exit.as_ref().map_or_else(||self.started.elapsed(),|(_,at,_)|at.saturating_duration_since(self.started));
        let mut value=json!({"processId":self.id,"pid":inner.process.pid,"generation":self.generation(),
            "phase":if inner.exit.is_some(){"exited"}else if inner.termination_requested{"terminating"}else{"running"},
            "startedAt":self.wall_started,"exitedAt":inner.exit.map(|(_,_,at)|at),"elapsedMs":elapsed.as_millis() as u64,
            "exitCode":inner.exit.and_then(|(status,_,_)|status.code),"signal":inner.exit.and_then(|(status,_,_)|status.signal).map(signal_name),"terminationRequested":inner.termination_requested,
            "treeExited":inner.tree_status=="exited","treeStatus":inner.tree_status,
            "stdout":inner.stdout.stats(),"stderr":inner.stderr.stats()});
        if let Some(restart)=self.restart.lock().unwrap().clone(){value["restart"]=restart;}value
    }
    pub(super) fn claimed(&self)->bool{self.inner.lock().unwrap().claimed}
    pub(super) fn generation(&self)->u32{self.generation.load(std::sync::atomic::Ordering::Acquire)}
    pub(super) fn set_generation(&self,value:u32){self.generation.store(value,std::sync::atomic::Ordering::Release);}
    pub(super) fn retire_generation(&self){let mut inner=self.inner.lock().unwrap();inner.stdout.output=None;inner.stderr.output=None;}
    pub(super) fn restart_state(&self,state:Value){*self.restart.lock().unwrap()=Some(state);(self.notify)("stateChanged",self.state());}
    pub(super) fn read(&self,stream:&str,offset:u64,size:usize)->Result<Value> {
        let inner=self.inner.lock().unwrap();
        if inner.released {return Err(failed("already-released","Process result was released"));}
        let stream=match stream {"stdout"=>&inner.stdout,"stderr"=>&inner.stderr,_=>return Err(failed("invalid-spec","Unknown output stream"))};
        let output=stream.output.as_ref().ok_or_else(||failed("output-not-collected","Stream is not collected"))?;
        let mut value=serde_json::to_value(output.read(offset,size)?).map_err(|_|failed("invalid-spec","Cannot encode process output"))?;
        value["stream"]=json!(if std::ptr::eq(stream,&inner.stderr){"stderr"}else{"stdout"});value["generation"]=json!(self.generation());Ok(value)
    }
    pub(super) fn schedule_terminate(&self,budget:Duration) {
        let mut inner=self.inner.lock().unwrap();
        if inner.tree_status=="exited" {return;}
        if !inner.termination_requested {eprintln!("[subprocess] {}",json!({"event":"terminate","processId":self.id}));if let Err(error)=inner.process.soft_terminate(){inner.io_error=Some(error);}}
        inner.termination_requested=true;inner.process.stdin.take();
        if inner.kill_started.is_some(){return;}
        let kill_at=Instant::now()+Duration::from_millis(effective_grace(self.grace_ms,budget.as_millis().min(u64::MAX as u128) as u64));
        inner.kill_at=Some(inner.kill_at.map_or(kill_at,|old|old.min(kill_at)));
    }
    pub(super) fn close_scope(&self) {
        let mut inner=self.inner.lock().unwrap();inner.process.stdin.take();let _=inner.process.kill();inner.process.close_scope();
        if inner.tree_status!="exited" {inner.tree_status="unknown";inner.quarantined=true;}
    }
    pub(super) fn close_stdin(&self)->Result<()> {
        let mut inner=self.inner.lock().unwrap();if inner.released{return Err(failed("already-released","Process result was released"));}
        inner.process.stdin.take();Ok(())
    }
    pub(super) fn write(&self,bytes:Vec<u8>,check:impl Fn()->Result<()>)->std::result::Result<usize,(Fault,usize)> {
        if bytes.len()>65_536 {return Err((failed("invalid-spec","Input chunk exceeds 64 KiB"),0));}
        let ticket=Arc::new(Mutex::new(Input {bytes,written:0,cancelled:false,result:None}));
        {
            let mut inner=self.inner.lock().unwrap();
            if inner.released {return Err((failed("already-released","Process was released"),0));}
            if inner.process.stdin.is_none(){return Err((failed("stdin-closed","Process input is closed"),0));}
            let size=ticket.lock().unwrap().bytes.len();
            if size==0{return Ok(0);}
            if inner.input.len()>=16 || inner.input_bytes+size>262_144 {return Err((failed("quota-exceeded","Process input queue is full"),0));}
            inner.input_bytes+=size;inner.input.push_back(ticket.clone());
        }
        loop {
            if let Err(error)=check() {
                let _inner=self.inner.lock().unwrap();let mut ticket=ticket.lock().unwrap();ticket.cancelled=true;
                return Err((error,ticket.written));
            }
            {let ticket=ticket.lock().unwrap();if let Some(result)=&ticket.result{return result.clone().map_err(|error|(error,ticket.written));}}
            thread::sleep(Duration::from_millis(2));
        }
    }
    pub(super) fn complete(&self)->bool {
        let inner=self.inner.lock().unwrap();
        inner.tree_status=="exited" && inner.exit.is_some() && inner.stdout.stats()["eof"]==true && inner.stderr.stats()["eof"]==true
    }
    pub(super) fn release(&self)->Result<()> {
        if !self.complete(){
            let state=self.state();
            return Err(if state["treeExited"]==true{failed("output-not-drained","Process output is still draining")}else{failed("tree-not-exited","Process tree is still active")});
        }
        let mut inner=self.inner.lock().unwrap();let first=!inner.released;
        if first{eprintln!("[subprocess] {}",json!({"event":"release","processId":self.id}));}
        inner.stdout.output=None;inner.stderr.output=None;inner.released=true;drop(inner);
        if first{(self.notify)("released",json!({"processId":self.id}));}Ok(())
    }
}

fn input_pump(session:Weak<Session>) {
    thread::spawn(move||loop {
        let Some(session)=session.upgrade() else{break;};
        let done={
            let mut inner=session.inner.lock().unwrap();
            if let Some(ticket)=inner.input.front().cloned() {
                let mut ticket=ticket.lock().unwrap();
                if ticket.cancelled {ticket.result=Some(Err(failed("cancelled","Input write cancelled")));}
                else if let Some(file)=inner.process.stdin.as_mut() {
                    let start=ticket.written;
                    match native::write_available(file,&ticket.bytes[start..]) {
                        Ok(size)=>{ticket.written+=size;if ticket.written==ticket.bytes.len(){ticket.result=Some(Ok(ticket.written));}},
                        Err(error)=>ticket.result=Some(Err(error)),
                    }
                }else{ticket.result=Some(Err(failed("stdin-closed","Process input is closed")));}
                if ticket.result.is_some(){inner.input.pop_front();inner.input_bytes-=ticket.bytes.len();}
            }
            (inner.exit.is_some() || inner.quarantined) && inner.input.is_empty()
        };
        drop(session);if done {break;}thread::sleep(Duration::from_millis(2));
    });
}

fn pump(session:Weak<Session>,mut file:File,stderr:bool) {
    thread::spawn(move||loop {
        let Some(session)=session.upgrade() else{break;};
        if session.inner.lock().unwrap().quarantined {break;}
        match native::read_available(&mut file) {
            Ok(Some(bytes)) if bytes.is_empty()=>{drop(session);thread::sleep(Duration::from_millis(5));},
            Ok(Some(bytes))=>{
                let event={
                    let mut inner=session.inner.lock().unwrap();
                    let stream=if stderr {&mut inner.stderr}else{&mut inner.stdout};
                    let Some(output)=stream.output.as_mut() else{break;};
                    let offset=output.stats()["totalBytes"].as_u64().unwrap();
                    let previous_retained=output.stats()["retainedFrom"].as_u64().unwrap();
                    match output.append(&bytes).and_then(|_|output.read(offset,bytes.len())) {
                        Ok(chunk)=>{if previous_retained==0 && chunk.retained_from>0{eprintln!("[subprocess] {}",json!({"event":"output-truncated","processId":session.id,"stream":if stderr{"stderr"}else{"stdout"}}));}serde_json::to_value(chunk).ok()},Err(error)=>{inner.io_error=Some(error);None}
                    }
                };
                if let Some(mut event)=event {event["processId"]=json!(session.id);event["stream"]=json!(if stderr{"stderr"}else{"stdout"});event["generation"]=json!(session.generation());(session.notify)("output",event);}
            }
            result=>{
                let mut inner=session.inner.lock().unwrap();
                if let Err(error)=result {inner.io_error=Some(error);}
                else {let stream=if stderr{&mut inner.stderr}else{&mut inner.stdout};if let Some(output)=stream.output.as_mut(){output.finish();}}
                break;
            }
        }
    });
}




































































































































