use super::{admission::{PreparedNode,EXECUTE},assets::Assets,program::Program,wire::{self,Expected,Identity}};
use crate::{models::plugin_host::{ErrorCode,HostError,Result,ServiceExport},plugin_host::{gateway::Binding,lifecycle::Lifecycle,requests::{authorized_all,authorized_instance,Deadline}}};
use serde_json::{json,Value};
use std::{collections::BTreeMap,fs::File,io::{BufRead,BufReader,Read,Write},path::Path,sync::{atomic::{AtomicBool,Ordering},mpsc::{self,Receiver,RecvTimeoutError},Arc,Mutex,Weak},thread,time::Duration};
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Node runtime is unavailable")}
fn allowed(lease:&Weak<AtomicBool>,deadline:Deadline)->Result<()>{deadline.check()?;if !lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)){return Err(HostError::new(ErrorCode::PluginDisabled,"Node instance was revoked"));}Ok(())}
fn pump(mut stdout:File,sender:mpsc::SyncSender<Result<Vec<u8>>>){
 thread::spawn(move||{let mut frame=Vec::new();let mut chunk=[0u8;4096];loop{
  let size=match stdout.read(&mut chunk){Ok(0)=>break,Ok(size)=>size,Err(_)=>{let _=sender.send(Err(unavailable()));return;}};
  for byte in &chunk[..size]{if *byte==b'\n'{if sender.send(Ok(std::mem::take(&mut frame))).is_err(){return;}}else{frame.push(*byte);}}
 }if !frame.is_empty(){let _=sender.send(Err(wire::invalid()));}});
}
enum CallFrame { Reply(Value), Host(crate::models::plugin_host::Request) }
struct PendingCall<'a>{process:&'a Process,id:&'a str}
impl Drop for PendingCall<'_>{
 fn drop(&mut self){if let Ok(mut pending)=self.process.pending.lock(){pending.remove(self.id);}}
}
pub(crate) struct Reply{pub ok:bool,pub data:Option<Value>,pub error:Option<ErrorCode>,pub message:Option<String>}
pub(crate) struct Process{
 child:crate::plugin_host::subprocess::worker::Worker,stdin:Option<Arc<Mutex<File>>>,output:Mutex<Receiver<Result<Vec<u8>>>>,
 pending:Mutex<BTreeMap<String,mpsc::SyncSender<CallFrame>>>,protocol_failed:AtomicBool,
 lease:Weak<AtomicBool>,runtime_lease:Weak<AtomicBool>,identity:Identity,_program:Program,exports:Vec<ServiceExport>,methods:BTreeMap<String,BTreeMap<String,wire::Contract>>,
 pub services:Value,running:bool,closed:bool,
 event_sender:mpsc::Sender<Value>,
 host_api:Option<Arc<super::host_api::OwnData>>,
}
impl Process{
 pub(crate) fn prepare(subprocess:&Arc<crate::plugin_host::subprocess::service::Service>,lifecycle:&Mutex<Lifecycle>,assets:&Assets,prepared:PreparedNode,cache:&Path,binding:Binding,deadline:Deadline)->Result<Self>{
  if binding.plugin_id!=prepared.plugin_id || binding.revision!=prepared.revision || uuid::Uuid::parse_str(&binding.instance_id).is_err(){return Err(HostError::new(ErrorCode::PermissionDenied,"Node identity differs from the admitted module"));}
  let lease=authorized_instance(lifecycle,&binding,&[EXECUTE],|instance|{deadline.check()?;if !instance.host_owned{return Err(HostError::new(ErrorCode::PermissionDenied,"Node runtime requires native background ownership"));}if instance.runtime_started.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).is_err(){return Err(HostError::new(ErrorCode::Conflict,"Node instance has already started"));}Ok(instance.lease())})?;
  let runtime_lease={let life=lifecycle.lock().map_err(|_|unavailable())?;super::lifecycle::lease(&life)?};
  let memory_mib = super::admission::memory_limits(&prepared);
  let program=Program::materialize(&prepared,cache,||{allowed(&runtime_lease,deadline)?;allowed(&lease,deadline)})?;
  allowed(&runtime_lease,deadline)?;allowed(&lease,deadline)?;
  let mut environment=BTreeMap::new();
  #[cfg(windows)] environment.insert("SystemRoot".into(),std::env::var("SystemRoot").map_err(|_|unavailable())?);
  if let Some(path)=crate::plugin_host::subprocess::resolve_host_executable("ffmpeg"){
   if let Some(path)=path.to_str(){environment.insert("MONO_FFMPEG_PATH".into(),path.into());}
  }
  let alive=lease.clone();let runtime_alive=runtime_lease.clone();
  let pipes=subprocess.launch(crate::plugin_host::subprocess::worker::Launch{
   plugin_id:binding.plugin_id.clone(),instance_id:binding.instance_id.clone(),executable:assets.binary.clone(),
   args:vec!["--max-old-space-size=64".into(),"--disable-proto=throw".into(),"--input-type=module".into(),"--eval".into(),include_str!("../../../../src/plugins/node-runtime/loader/bootstrap.mjs").into()],
   cwd:std::env::current_dir().map_err(|_|unavailable())?,environment:Some(environment),plugin_memory_mib:Some(memory_mib),timeout:deadline.remaining(),
  },Arc::new(move||alive.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)) && runtime_alive.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)))).map_err(|message|HostError::new(ErrorCode::ServiceUnavailable,message))?;
  let (sender,output)=mpsc::sync_channel(8);let (event_sender,event_output)=mpsc::channel();
  let mut process=Self{event_sender,child:pipes.child,stdin:Some(Arc::new(Mutex::new(pipes.stdin))),output:Mutex::new(output),pending:Mutex::default(),protocol_failed:AtomicBool::new(false),lease,runtime_lease,identity:Identity{binding,module_id:prepared.module_id,nonce:uuid::Uuid::new_v4().to_string()},_program:program,exports:prepared.exports,methods:BTreeMap::new(),services:Value::Null,running:false,closed:false,host_api:None};
  let event_stdin=process.stdin.as_ref().unwrap().clone();let event_lease=process.lease.clone();let event_job=process.child.control();let event_identity=process.identity.frame("host.event");
  thread::spawn(move||{while let Ok(event)=event_output.recv(){
   if !event_lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)){break;}
   let mut frame=event_identity.clone();frame["requestId"]=json!(uuid::Uuid::new_v4().to_string());frame["data"]=event;
   let result=(||{let bytes=wire::encode(&frame)?;let mut stdin=event_stdin.lock().map_err(|_|unavailable())?;stdin.write_all(&bytes).and_then(|_|stdin.flush()).map_err(|_|unavailable())})();
   if result.is_err(){let _=event_job.kill();break;}
  }});pump(pipes.stdout,sender);
  {let stderr=pipes.stderr;let plugin_id=process.identity.binding.plugin_id.clone();thread::spawn(move||{for line in BufReader::new(stderr).lines(){match line{Ok(line)=>crate::plugin_host::runtime_log::write("warn", "plugin-node", format_args!("[plugin-node:{plugin_id}] {line}")),Err(_)=>break,}}});}
  let mut init=process.identity.frame("init");init["hostUrl"]=json!(tauri::Url::from_file_path(&assets.host).map_err(|_|unavailable())?.as_str());init["entryUrl"]=json!(tauri::Url::from_file_path(&process._program.entry).map_err(|_|unavailable())?.as_str());init["exports"]=serde_json::to_value(&process.exports).map_err(|_|unavailable())?;
  process.write(wire::encode(&init)?,deadline,false).map_err(|mut error|{error.message=format!("Node preparation write: {}",error.message);error})?;process.receive(Expected::Prepared,deadline,false,None,None).map_err(|mut error|{error.message=format!("Node preparation handshake: {}",error.message);error})?;Ok(process)
 }
 pub(crate) fn activate(&mut self,lifecycle:&Mutex<Lifecycle>,deadline:Deadline)->Result<()>{
  if self.closed || self.running{return Err(unavailable());}allowed(&self.runtime_lease,deadline)?;allowed(&self.lease,deadline)?;
  let id=uuid::Uuid::new_v4().to_string();let mut frame=self.identity.frame("activate");frame["requestId"]=json!(id);let bytes=wire::encode(&frame)?;if bytes.len()>4096{return Err(wire::invalid());}
  let result=(||{
   // The inert prepared acknowledgement guarantees the pipe has consumed the
   // only previous frame. This small activation commit precedes plugin import.
   authorized_all(lifecycle,&self.identity.binding,&[EXECUTE],||{allowed(&self.runtime_lease,deadline)?;allowed(&self.lease,deadline)?;self.stdin.as_ref().ok_or_else(unavailable)?.lock().map_err(|_|unavailable())?.write_all(&bytes).map_err(|_|unavailable())?;Ok(())})?;
   let ready=self.receive(Expected::Ready(&id),deadline,false,None,None)?;let methods=wire::methods(&ready["services"],&self.exports)?;allowed(&self.runtime_lease,deadline)?;allowed(&self.lease,deadline)?;self.methods=methods;self.services=ready["services"].clone();self.running=true;Ok(())
  })();if result.is_err(){self.stop();}result
 }
 
 pub(crate) fn invoke_cancellable(&self,service:&str,method:&str,params:Value,deadline:Deadline,cancelled:Option<&dyn Fn()->bool>,delegated:Option<&super::delegation::Handler<'_>>,ticket:Option<&super::cancellation::Ticket>)->Result<Reply>{
  if self.closed || !self.running{return Err(unavailable());}allowed(&self.runtime_lease,deadline)?;allowed(&self.lease,deadline)?;
  if cancelled.is_some_and(|cancelled|cancelled()){return Err(HostError::new(ErrorCode::Cancelled,"Remote call was cancelled before dispatch"));}
  let contract=self.methods.get(service).and_then(|methods|methods.get(method)).cloned().ok_or_else(||HostError::invalid("Node service method is not declared"))?;
  if !contract.input.accepts(&params){return Err(HostError::invalid("Node method input does not match its schema"));}
  if contract.kind==crate::plugin_host::remote::contract::Kind::MusicV3{crate::plugin_host::remote::music::validate(method,&params,false)?;}else if contract.kind==crate::plugin_host::remote::contract::Kind::LyricsV1{crate::plugin_host::remote::lyrics::validate(method,&params,false)?;}else if contract.kind==crate::plugin_host::remote::contract::Kind::CoverV1{crate::plugin_host::remote::covers::validate(method,&params,false)?;}
  let result_limit=params[if method=="readResource"{"maxBytes"}else{"limit"}].as_u64();let id=uuid::Uuid::new_v4().to_string();let mut frame=self.identity.frame("call");frame["requestId"]=json!(id);frame["serviceId"]=json!(service);frame["method"]=json!(method);frame["params"]=params;if let Some(id)=ticket.and_then(|ticket|ticket.operation_id()){frame["operationId"]=json!(id);}let bytes=wire::encode(&frame)?;
  let (sender,receiver)=mpsc::sync_channel(8);
  self.pending.lock().map_err(|_|unavailable())?.insert(id.clone(),sender);
  let _pending=PendingCall{process:self,id:&id};
  if let Some(ticket)=ticket{ticket.attempted()?;}
  let result=(||{self.write(bytes,deadline,false)?;let reply=self.receive_call(&id,&receiver,deadline,cancelled,delegated)?;if reply["ok"]==true && !contract.output.accepts(&reply["data"]){return Err(wire::invalid());}if reply["ok"]==true && contract.kind==crate::plugin_host::remote::contract::Kind::MusicV3{crate::plugin_host::remote::music::validate_response(method,&reply["data"],result_limit)?;}else if reply["ok"]==true && contract.kind==crate::plugin_host::remote::contract::Kind::LyricsV1{crate::plugin_host::remote::lyrics::validate_response(method,&reply["data"],result_limit)?;}else if reply["ok"]==true && contract.kind==crate::plugin_host::remote::contract::Kind::CoverV1{crate::plugin_host::remote::covers::validate(method,&reply["data"],true)?;}Ok(Reply{ok:reply["ok"]==true,data:reply.get("data").cloned(),message:reply["message"].as_str().map(str::to_owned),error:reply.get("code").cloned().and_then(|code|serde_json::from_value(code).ok())})})();if let (Some(ticket),Ok(reply))=(ticket,&result){ticket.returned(reply.ok)?;}result
 }
 pub(crate) fn protocol_failed(&self)->bool{self.protocol_failed.load(Ordering::Acquire)}
 fn receive_call(&self,id:&str,receiver:&Receiver<CallFrame>,deadline:Deadline,cancelled:Option<&dyn Fn()->bool>,delegated:Option<&super::delegation::Handler<'_>>)->Result<Value>{
  loop{
   if deadline.check().is_err() || cancelled.is_some_and(|check|check()){
    let mut frame=self.identity.frame("cancel");frame["requestId"]=json!(id);
    let _=self.write(wire::encode(&frame)?,Deadline::after(Duration::from_millis(50)),false);
    deadline.check()?;
    return Err(HostError::new(ErrorCode::Cancelled,"Remote call was cancelled"));
   }
   self.check(deadline,false)?;
   if self.protocol_failed(){return Err(wire::invalid());}
   match receiver.try_recv(){
    Ok(CallFrame::Reply(value))=>return Ok(value),
    Ok(CallFrame::Host(request))=>{self.host_reply(request,deadline,false,delegated.map(|handler|(id,handler)))?;continue;},
    Err(mpsc::TryRecvError::Disconnected)=>return Err(unavailable()),
    _=>(),
   }
   let frame=match self.output.try_lock(){
    Ok(output)=>output.recv_timeout(deadline.remaining().min(Duration::from_millis(5))),
    Err(std::sync::TryLockError::WouldBlock)=>{thread::sleep(Duration::from_millis(1));continue;},
    Err(_)=>return Err(unavailable()),
   };
   let bytes=match frame{Ok(Ok(bytes))=>bytes,Err(RecvTimeoutError::Timeout)=>continue,_=>{
    self.protocol_failed.store(true,Ordering::Release);return Err(unavailable());
   }};
   if let Err(error)=self.route(&bytes,Deadline::after(Duration::from_secs(4)),false){
    self.protocol_failed.store(true,Ordering::Release);return Err(error);
   }
  }
 }
 fn route(&self,bytes:&[u8],deadline:Deadline,cleanup:bool)->Result<()>{
  let (id,frame)=if let Some(request)=wire::host_request(bytes,&self.identity)?{
   if matches!(request.method.as_str(),"call.progress"|"call.domain.get"){
    let id=request.params["callId"].as_str().ok_or_else(wire::invalid)?.to_owned();
    let pending=self.pending.lock().map_err(|_|unavailable())?;
    if let Some(sender)=pending.get(&id){
     return sender.try_send(CallFrame::Host(request)).or_else(|e|match e{mpsc::TrySendError::Disconnected(_)=>Ok(()),_=>Err(e)}).map_err(|_|wire::invalid());
    }
    drop(pending);
   }
   return self.host_reply(request,deadline,cleanup,None);
  }else{
   let parsed:Value=serde_json::from_slice(bytes).map_err(|_|wire::invalid())?;
   let id=parsed["requestId"].as_str().unwrap_or("");
   (id.to_owned(),CallFrame::Reply(wire::decode(bytes,&self.identity,Expected::Response(id))?))
  };
  if let Some(sender)=self.pending.lock().map_err(|_|unavailable())?.get(&id){
   sender.try_send(frame).or_else(|e|match e{mpsc::TrySendError::Disconnected(_)=>Ok(()),_=>Err(e)}).map_err(|_|wire::invalid())?;
  }
  Ok(())
 }
 pub(crate) fn shutdown(&mut self,deadline:Deadline)->Result<()>{
  if self.closed{return Ok(());}if !self.running{self.stop();return Ok(());}self.child.begin_cleanup();self.closed=true;
  let id=uuid::Uuid::new_v4().to_string();let mut frame=self.identity.frame("shutdown");frame["requestId"]=json!(id);
  let result=(||{self.write(wire::encode(&frame)?,deadline,true)?;let reply=self.receive(Expected::Response(&id),deadline,true,None,None)?;if reply["ok"]!=true{return Err(unavailable());}Ok(())})();self.stop();result
 }
 fn check(&self,deadline:Deadline,cleanup:bool)->Result<()>{if cleanup{deadline.check()}else{if self.closed{return Err(unavailable());}allowed(&self.runtime_lease,deadline)?;allowed(&self.lease,deadline)}}
 fn write(&self,bytes:Vec<u8>,deadline:Deadline,cleanup:bool)->Result<()>{
  self.check(deadline,cleanup)?;let stdin=self.stdin.as_ref().ok_or_else(unavailable)?.clone();let (sender,receiver)=mpsc::sync_channel(1);
  thread::spawn(move||{let result=(||{let mut writer=stdin.lock().map_err(|_|unavailable())?;writer.write_all(&bytes).and_then(|_|writer.flush()).map_err(|_|unavailable())})();let _=sender.send(result);});
  loop{self.check(deadline,cleanup)?;match receiver.recv_timeout(deadline.remaining().min(Duration::from_millis(10))){Ok(result)=>{result?;self.check(deadline,cleanup)?;return Ok(());},Err(RecvTimeoutError::Timeout)=>(),Err(_)=>{self.check(deadline,cleanup)?;return Err(unavailable());}}}
 }
 pub(crate) fn attach_host_api(&mut self,host_api:Arc<super::host_api::OwnData>){self.host_api=Some(host_api);}
 pub(crate) fn begin_cleanup(&mut self){self.child.begin_cleanup();}
 fn host_reply(&self,request:crate::models::plugin_host::Request,deadline:Deadline,cleanup:bool,delegated:Option<(&str,&super::delegation::Handler<'_>)>)->Result<()>{
  // Complete host work before the Node port's five-second deadline. The
  // original outer deadline still governs writing the bounded error reply.
  let host_deadline=Deadline::after(deadline.remaining().min(Duration::from_secs(4)));
  let result=if cleanup{Err(HostError::new(ErrorCode::PluginDisabled,"Node cleanup cannot start business host reads"))}else if request.method=="call.progress"{
   (||{#[derive(serde::Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Progress{call_id:String,completed:u32,total:u32}
    let input:Progress=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid operation progress"))?;let(_,handler)=delegated.filter(|(id,_)|*id==input.call_id).ok_or_else(||HostError::new(ErrorCode::PermissionDenied,"Call progress scope is not active"))?;handler(&crate::models::plugin_host::Request{api_version:2,request_id:request.request_id.clone(),method:"operations.progress".into(),params:json!({"completed":input.completed,"total":input.total})},host_deadline)
   })()
  }else if request.method=="call.domain.get"{
   (||{#[derive(serde::Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]struct Read{call_id:String,domain:String,version:u64,table:String,key:String,#[serde(default)]backend:Option<String>}
    let input:Read=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid delegated storage request"))?;
    let(_,handler)=delegated.filter(|(id,_)|*id==input.call_id).ok_or_else(||HostError::new(ErrorCode::PermissionDenied,"Call storage scope is not active"))?;
    handler(&crate::models::plugin_host::Request{api_version:2,request_id:request.request_id.clone(),method:"storage.domain.get".into(),params:json!({"domain":input.domain,"version":input.version,"table":input.table,"key":input.key,"backend":input.backend.unwrap_or_else(||"sqlite".into())})},host_deadline)
   })()
  }else{self.host_api.as_ref().ok_or_else(unavailable).and_then(|host|host.read_module(&self.identity.binding,&self.identity.module_id,&request,host_deadline,{let sender=self.event_sender.clone();Arc::new(move|frame|{let _=sender.send(frame);})}))};
  let mut response=self.identity.frame("host.response");response["requestId"]=json!(request.request_id);
  let body = match result {
   Ok(data) => crate::api_response::ApiResponse::success(data),
   Err(error) => {
    crate::api_response::ApiResponse { code: error.code.response_code(), data: error.details, ..crate::api_response::ApiResponse::error(format!("Node host {}: {}",request.method,error.message)) }
   },
  };
  response["code"]=json!(body.code);
  response["message"]=json!(body.message);
  response["data"]=json!(body.data);
  self.write(wire::encode(&response)?,deadline,cleanup)
 }
 fn receive(&mut self,expected:Expected<'_>,deadline:Deadline,cleanup:bool,cancelled:Option<(&str,&dyn Fn()->bool)>,delegated:Option<(&str,&super::delegation::Handler<'_>)>)->Result<Value>{
  let mut sent_cancel=false;
  loop{self.check(deadline,cleanup)?;
   if !sent_cancel{if let Some((id,cancelled))=cancelled{if cancelled(){let mut frame=self.identity.frame("cancel");frame["requestId"]=json!(id);self.write(wire::encode(&frame)?,deadline,cleanup)?;sent_cancel=true;}}}
   match self.output.lock().map_err(|_|unavailable())?.recv_timeout(deadline.remaining().min(Duration::from_millis(10))){Ok(bytes)=>{let bytes=bytes?;if let Some(request)=wire::host_request(&bytes,&self.identity)?{self.host_reply(request,deadline,cleanup,delegated)?;continue;}if cleanup{let frame:Value=serde_json::from_slice(&bytes).map_err(|_|wire::invalid())?;if let Expected::Response(id)=expected{if frame["type"]=="response" && frame["requestId"]!=id{self.route(&bytes,deadline,true)?;continue;}}}let value=wire::decode(&bytes,&self.identity,expected)?;self.check(deadline,cleanup)?;return Ok(value);},Err(RecvTimeoutError::Timeout)=>(),Err(_)=>{self.check(deadline,cleanup)?;return Err(unavailable());}}}
 }
 
 pub(crate) fn healthy(&mut self)->bool{
  if allowed(&self.runtime_lease,Deadline::after(Duration::from_millis(1))).is_err() || self.protocol_failed() || self.closed || !self.running || !matches!(self.child.is_running(),Ok(true)) || !self.lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)){return false;}
  let deadline=Deadline::after(Duration::from_millis(500));
  for _ in 0..8{match self.output.get_mut().unwrap().try_recv(){Err(mpsc::TryRecvError::Empty)=>return true,Ok(Ok(bytes))=>{if self.route(&bytes,deadline,false).is_err(){return false;}},_=>return false}}true
 }
 pub(crate) fn stop(&mut self)->bool{
  self.closed=true;self.running=false;self.stdin.take();self.child.stop(Duration::from_secs(2))
 }
}
impl Drop for Process{fn drop(&mut self){self.stop();}}


