use super::{Kind,config::Config};
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{gateway::Binding,lifecycle::Lifecycle,remote::native::CallGuard,storage_files::RecordStream,otel::Reporter,requests::authorized_all}};
use serde::Serialize;
use serde_json::{Value,json};
use std::{sync::{Arc,Weak,Mutex,mpsc::{self,SyncSender,TrySendError},atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
pub(super) enum Proof {Remote(CallGuard),
}
pub(super) struct Guard{pub binding:Binding,pub proof:Proof,pub deadline:Instant,pub remote:bool}
impl Guard{pub fn check(&self)->Result<()>{if Instant::now()>=self.deadline{return Err(unavailable());}match &self.proof{Proof::Remote(guard)=>guard.check()}}}
#[derive(Clone,Default,Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct WriteStatus {pub recorded:u64,pub filtered:u64,pub write_failures:u64,pub pending:usize,pub processing:bool,pub closed:bool}
enum Job {Record(Value,Guard,mpsc::Sender<Result<Value>>),Flush(Instant,bool,mpsc::Sender<Result<Value>>)}
pub(super) struct Writer {tx:SyncSender<Job>,admission:Mutex<()>,accepting:AtomicBool,pub status:Arc<Mutex<WriteStatus>>,lease:Weak<AtomicBool>,reporter:Option<Arc<Reporter>>,reporting_enabled:bool,shutdown_ms:u64}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Record writer unavailable")}
pub(super) fn alive(lease:&Weak<AtomicBool>)->bool{lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))}
impl Writer {
    pub fn start(kind:Kind,config:&Config,stream:Option<RecordStream>,reporter:Option<Arc<Reporter>>,lease:Weak<AtomicBool>,lifecycle:Arc<Mutex<Lifecycle>>)->Result<Self>{
        let(tx,rx)=mpsc::sync_channel(config.max_write_queue);let status=Arc::new(Mutex::new(WriteStatus::default()));let state=Arc::clone(&status);let owner=lease.clone();let channel=reporter.clone();let enabled=config.reporting_enabled;
        std::thread::Builder::new().name(format!("mono-{}-writer",kind.label())).spawn(move||{
            let mut stream=stream;
            loop{
                if !alive(&owner){break;}
                let job=match rx.recv_timeout(Duration::from_millis(100)){Ok(job)=>job,Err(mpsc::RecvTimeoutError::Timeout)=>continue,Err(_)=>break};
                match job{
                    Job::Record(value,guard,reply)=>{
                        state.lock().unwrap().processing=true;
                        let permissions=if guard.remote{vec!["services.call",kind.permission()]}else{vec![kind.permission()]};
                        let result=authorized_all(&lifecycle,&guard.binding,&permissions,||{
                            guard.check()?;if !alive(&owner){return Err(unavailable());}
                            stream.as_mut().ok_or_else(unavailable)?.append(&value)
                        });
                        let receipt=result.map(|_|{
                            let reporting=if !enabled{"disabled"}else if channel.as_ref().is_some_and(|channel|channel.emit(&value)){"queued"}else{"dropped"};
                            json!({"recordId":value["recordId"],"local":"written","reporting":reporting})
                        });
                        {let mut status=state.lock().unwrap();status.processing=false;status.pending=status.pending.saturating_sub(1);if receipt.is_ok(){status.recorded+=1;}else{status.write_failures+=1;}}
                        let _=reply.send(receipt);
                    },
                    Job::Flush(deadline,stop,reply)=>{
                        let local={let _authority=lifecycle.lock().unwrap();if alive(&owner){stream.as_mut().map_or(Ok(()),|stream|if stop{stream.close()}else{stream.flush(true)})}else{Err(unavailable())}};
                        let network=channel.as_ref().is_none_or(|channel|if stop{channel.shutdown(deadline.saturating_duration_since(Instant::now()))}else{channel.flush(deadline.saturating_duration_since(Instant::now()))});
                        let _=reply.send(local.map(|_|json!({"synced":true,"networkDrained":network})));if stop{break;}
                    },
                }
            }
            // Revoked ownership cannot flush metadata into a replacement writer's stream.
            while let Ok(job)=rx.try_recv(){match job{Job::Record(_,_,reply)=>{let _=reply.send(Err(unavailable()));},Job::Flush(_,_,reply)=>{let _=reply.send(Err(unavailable()));}}}
            if let Some(channel)=channel{channel.abort();}drop(stream);let mut status=state.lock().unwrap();status.pending=0;status.closed=true;
        }).map_err(|_|unavailable())?;
        Ok(Self{tx,admission:Mutex::new(()),accepting:AtomicBool::new(true),status,lease,reporter,reporting_enabled:config.reporting_enabled,shutdown_ms:config.shutdown_ms})
    }
    pub fn record(&self,value:Value,guard:Guard)->Result<Value>{
        guard.check()?;let deadline=guard.deadline;let(tx,rx)=mpsc::channel();
        {let _gate=self.admission.lock().unwrap();if !self.accepting.load(Ordering::Acquire)||!alive(&self.lease){return Err(unavailable());}
            self.status.lock().unwrap().pending+=1;
            if let Err(error)=self.tx.try_send(Job::Record(value,guard,tx)){let mut status=self.status.lock().unwrap();status.pending=status.pending.saturating_sub(1);return Err(match error{TrySendError::Full(_)=>HostError::new(ErrorCode::Conflict,"Local record queue is full"),_=>unavailable()});}
        }
        rx.recv_timeout(deadline.saturating_duration_since(Instant::now())).map_err(|_|unavailable())?
    }
    pub fn filtered(&self,disabled:bool)->Value{if !disabled{self.status.lock().unwrap().filtered+=1;}json!({"recordId":null,"local":if disabled{"disabled"}else{"filtered"},"reporting":"disabled"})}
    pub fn accepting(&self)->bool{self.accepting.load(Ordering::Acquire)&&!self.status.lock().unwrap().closed}
    pub fn status(&self)->Value{json!({"recording":self.status.lock().unwrap().clone(),"reporter":self.reporter.as_ref().map(|reporter|reporter.status()),"reportingEnabled":self.reporting_enabled})}
    pub fn flush(&self,timeout:Duration)->Result<Value>{self.control(timeout,false)}
    pub fn shutdown(&self,timeout:Duration)->Result<Value>{self.control(timeout.min(Duration::from_millis(self.shutdown_ms)),true)}
    fn control(&self,timeout:Duration,stop:bool)->Result<Value>{
        let deadline=Instant::now()+timeout;let(tx,rx)=mpsc::channel();let mut job=Job::Flush(deadline,stop,tx);
        {let _gate=self.admission.lock().unwrap();if stop{self.accepting.store(false,Ordering::Release);}else if !self.accepting.load(Ordering::Acquire){return Err(unavailable());}
            loop{match self.tx.try_send(job){Ok(())=>break,Err(TrySendError::Full(returned)) if stop && Instant::now()<deadline=>{job=returned;std::thread::sleep(Duration::from_millis(1));},Err(_)=>{if stop{if let Some(reporter)=&self.reporter{reporter.abort();}}return Err(unavailable());}}}
        }
        rx.recv_timeout(deadline.saturating_duration_since(Instant::now())).map_err(|_|{if stop{if let Some(reporter)=&self.reporter{reporter.abort();}}unavailable()})?
    }
}
impl Drop for Writer{fn drop(&mut self){self.accepting.store(false,Ordering::Release);if let Some(reporter)=&self.reporter{reporter.abort();}}}
