// Host-only, lossless pipe handoff. The public Remote service never exposes
// these handles; ownership and process budgets still use the same Service.
use super::{service::Service,process::Session,registry::Owner,spec::{SpawnRequest,SpawnSpec,InputMode,OutputPolicy,EnvironmentMode}};
use std::{collections::BTreeMap,fs::File,path::PathBuf,sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
pub(super) struct Streams{pub input:File,pub output:File,pub errors:File}
pub(crate) struct Launch {
    pub plugin_id:String,pub instance_id:String,pub executable:PathBuf,pub args:Vec<String>,pub cwd:PathBuf,
    // None inherits the scrubbed host environment; Some is an explicit empty-base environment.
    pub environment:Option<BTreeMap<String,String>>,pub plugin_memory_mib:Option<(usize,usize)>,pub timeout:Duration,
}
pub(crate) struct Pipes{pub child:Worker,pub stdin:File,pub stdout:File,pub stderr:File}
pub(crate) struct Worker{service:Arc<Service>,owner:Owner,session:Arc<Session>,live:Arc<AtomicBool>,cleanup:Arc<Mutex<Option<Instant>>>}
#[derive(Clone)]pub(crate) struct Control{session:Arc<Session>}
impl Service {
    pub(crate) fn launch(self:&Arc<Self>,launch:Launch,owner_alive:Arc<dyn Fn()->bool+Send+Sync>)->Result<Pipes,String>{
        let live=Arc::new(AtomicBool::new(true));let weak=Arc::downgrade(&live);let cleanup=Arc::new(Mutex::new(None::<Instant>));let until=cleanup.clone();
        let alive:Arc<dyn Fn()->bool+Send+Sync>=Arc::new(move||weak.upgrade().is_some_and(|live|live.load(Ordering::Acquire)) && (owner_alive() || until.lock().unwrap().is_some_and(|until|Instant::now()<until)));
        let owner=Owner{plugin_id:launch.plugin_id,instance_id:launch.instance_id};
        let deadline=Instant::now()+launch.timeout;
        let spec=SpawnSpec{executable:launch.executable.to_str().ok_or("Worker executable must be Unicode")?.into(),args:launch.args,cwd:launch.cwd.to_str().ok_or("Worker directory must be Unicode")?.into(),
            env_mode:if launch.environment.is_some(){EnvironmentMode::Empty}else{EnvironmentMode::Inherit},env:launch.environment.unwrap_or_default().into_iter().map(|(key,value)|(key,Some(value))).collect(),stdin:InputMode::Pipe,stdout:OutputPolicy::Ignore{},stderr:OutputPolicy::Ignore{},grace_ms:100};
        let request=SpawnRequest{request_id:uuid::Uuid::new_v4().to_string(),startup_timeout_ms:launch.timeout.as_millis().clamp(100,10000) as u64,spec,restart:None};
        let streams=Arc::new(Mutex::new(None));let check_alive=alive.clone();
        let session=self.spawn_mode(owner.clone(),request,alive,Arc::new(|_,_|{}),Some(streams.clone()),launch.plugin_memory_mib,||{
            if !check_alive(){return Err(super::service::fault("permission-denied","Worker owner was revoked"));}
            if Instant::now()>=deadline{return Err(super::service::fault("startup-timeout","Worker launch deadline expired"));}Ok(())
        }).map_err(|error|format!("{}: {}",error.reason,error.message))?;
        let pipes=streams.lock().unwrap().take().ok_or("Worker pipes were not delivered")?;
        Ok(Pipes{child:Worker{service:self.clone(),owner,session,live,cleanup},stdin:pipes.input,stdout:pipes.output,stderr:pipes.errors})
    }
}
impl Worker {
    pub(crate) fn id(&self)->u32{self.session.state()["pid"].as_u64().unwrap() as u32}
    pub(crate) fn control(&self)->Control{Control{session:self.session.clone()}}
    pub(crate) fn is_running(&self)->Result<bool,String>{Ok(self.session.observe()["phase"]!="exited")}
    pub(crate) fn begin_cleanup(&self){*self.cleanup.lock().unwrap()=Some(Instant::now()+Duration::from_secs(1));}
    pub(crate) fn kill(&self)->Result<(),String>{self.control().kill()}
    pub(crate) fn stop(&self,budget:Duration)->bool {
        self.live.store(false,Ordering::Release);let _=self.kill();let end=Instant::now()+budget;
        while !self.session.complete(){if Instant::now()>=end{return false;}std::thread::sleep(Duration::from_millis(5));}
        let _=self.service.release(&self.owner,&self.session.id);self.service.tick();true
    }
}
impl Control{pub(crate) fn kill(&self)->Result<(),String>{self.session.schedule_terminate(Duration::ZERO);Ok(())}}
impl Drop for Worker{fn drop(&mut self){self.live.store(false,Ordering::Release);self.session.schedule_terminate(Duration::ZERO);self.service.tick();}}


































