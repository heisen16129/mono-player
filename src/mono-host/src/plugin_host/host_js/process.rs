//! Isolated QuickJS HTTP program: the parent exchanges JSON metadata only.
use crate::plugin_host::{gateway::Binding, js_runtime::engine::{HostRequest, ScriptWorker}, subprocess::{service::Service, worker::{Launch, Worker as Child}}};
use serde_json::{json, Value};
use std::{collections::{BTreeMap, HashMap}, io::{self, BufRead, BufReader, Read, Write}, sync::{atomic::{AtomicBool, AtomicUsize, Ordering}, mpsc, Arc, Mutex, Weak}, time::Duration};

const MAX_FRAME: usize = 32 * 1024 * 1024;
type Reply = Result<Value, String>;
type Handler = Arc<dyn Fn(String, Value) -> Reply + Send + Sync>;

struct Wire {
    output: Mutex<Box<dyn Write + Send>>,
    pending: Mutex<HashMap<String, mpsc::SyncSender<Reply>>>,
    alive: AtomicBool,
    active: AtomicUsize,
}
impl Wire {
    fn new(output: impl Write + Send + 'static) -> Arc<Self> {
        Arc::new(Self { output: Mutex::new(Box::new(output)), pending: Mutex::default(), alive: AtomicBool::new(true), active: AtomicUsize::new(0) })
    }
    fn send(&self, frame: Value) -> Result<(), String> {
        let mut raw = serde_json::to_vec(&frame).map_err(|e| e.to_string())?;
        if raw.len() > MAX_FRAME { return Err("QuickJS process frame is too large".into()); }
        raw.push(b'\n');
        let mut out = self.output.lock().map_err(|_| "QuickJS process pipe closed")?;
        out.write_all(&raw).and_then(|_| out.flush()).map_err(|e| e.to_string())
    }
    fn ask(&self, kind: &str, method: &str, input: Value, timeout: Duration) -> Reply {
        self.ask_cancelable(kind,method,input,timeout,None)
    }
    fn ask_cancelable(&self,kind:&str,method:&str,input:Value,timeout:Duration,cancelled:Option<Arc<AtomicBool>>)->Reply{
        let id = uuid::Uuid::new_v4().simple().to_string();
        let (tx, rx) = mpsc::sync_channel(1);
        {
            let mut pending = self.pending.lock().map_err(|_| "QuickJS process pipe closed")?;
            if !self.alive.load(Ordering::Acquire) || pending.len() >= 32 {
                return Err("QuickJS process is closed or busy".into());
            }
            pending.insert(id.clone(), tx);
        }
        let result=self.send(json!({"kind":kind,"id":id,"method":method,"input":input})).and_then(|_|{
            let deadline=std::time::Instant::now()+timeout;
            loop{
                if cancelled.as_ref().is_some_and(|flag|flag.load(Ordering::Acquire)){return Err("QuickJS process call cancelled".into());}
                let remaining=deadline.saturating_duration_since(std::time::Instant::now());
                if remaining.is_zero(){return Err("QuickJS process request timed out".into());}
                let wait=if cancelled.is_some(){remaining.min(Duration::from_millis(20))}else{remaining};
                match rx.recv_timeout(wait){Ok(value)=>return value,Err(mpsc::RecvTimeoutError::Timeout)=>continue,Err(mpsc::RecvTimeoutError::Disconnected)=>return Err("QuickJS process closed".into())}
            }
        });
        if let Ok(mut pending) = self.pending.lock() { pending.remove(&id); }
        result
    }
    fn reply(&self, id: &str, result: Reply) {
        let value = match result {
            Ok(data) => json!({"kind":"reply","id":id,"ok":true,"data":data}),
            Err(error) => json!({"kind":"reply","id":id,"ok":false,"error":error}),
        };
        let _ = self.send(value);
    }
    fn read(self: Arc<Self>, mut reader: impl BufRead, kind: &str, handler: Handler) {
        while let Ok(Some(frame)) = read_frame(&mut reader) {
            let (Some(id), Some(message)) = (frame["id"].as_str(), frame["kind"].as_str()) else { break };
            if message == "reply" {
                if let Ok(mut pending) = self.pending.lock() {
                    if let Some(tx) = pending.remove(id) {
                        let reply = if frame["ok"] == true { Ok(frame["data"].clone()) }
                            else { Err(frame["error"].as_str().unwrap_or("QuickJS process call failed").to_owned()) };
                        let _ = tx.send(reply);
                    }
                }
            } else if message == kind {
                if self.active.fetch_add(1, Ordering::AcqRel) >= 24 {
                    self.active.fetch_sub(1, Ordering::AcqRel);
                    self.reply(id, Err("QuickJS process request queue full".into()));
                    continue;
                }
                let wire = self.clone();
                let handler = handler.clone();
                let id = id.to_owned();
                std::thread::spawn(move || {
                    let result = handler(frame["method"].as_str().unwrap_or_default().into(), frame["input"].clone());
                    wire.reply(&id, result);
                    wire.active.fetch_sub(1, Ordering::AcqRel);
                });
            } else { break; }
        }
        self.alive.store(false, Ordering::Release);
        if let Ok(mut pending) = self.pending.lock() { pending.clear(); }
    }
}
fn read_frame(reader: &mut impl BufRead) -> Result<Option<Value>, String> {
    let mut raw = Vec::new();
    let size = reader.take((MAX_FRAME + 1) as u64).read_until(b'\n', &mut raw).map_err(|e| e.to_string())?;
    if size == 0 { return Ok(None); }
    if size > MAX_FRAME || raw.last() != Some(&b'\n') { return Err("Invalid QuickJS process frame".into()); }
    serde_json::from_slice(&raw).map(Some).map_err(|e| e.to_string())
}

pub struct Process {
    child: Child,
    wire: Arc<Wire>,
}
impl Process {
    pub fn start(service: &Arc<Service>, binding: &Binding, source: Vec<u8>, methods: Arc<[String]>,
        runtime: Weak<AtomicBool>, lease: Weak<AtomicBool>, host: HostRequest, media_allowed: bool) -> Result<Self, String> {
        Self::launch_at(service,binding,source,methods,runtime,lease,host,media_allowed,
            std::env::current_exe().map_err(|e|e.to_string())?)
    }
    fn launch_at(service:&Arc<Service>, binding:&Binding, source:Vec<u8>, methods:Arc<[String]>,
        runtime:Weak<AtomicBool>, lease:Weak<AtomicBool>, host:HostRequest, media_allowed:bool,
        executable:std::path::PathBuf)->Result<Self,String> {
        let mut environment = BTreeMap::new();
        #[cfg(windows)]
        environment.insert("SystemRoot".into(), std::env::var("SystemRoot").map_err(|e| e.to_string())?);
        // The child intentionally gets a minimal environment. Without these
        // values Windows falls back to the protected Windows directory for
        // Seek's temporary MP3, which makes preparation return HTTP 503.
        let temp = std::env::temp_dir().to_string_lossy().into_owned();
        #[cfg(windows)]
        { environment.insert("TEMP".into(), temp.clone()); environment.insert("TMP".into(), temp); }
        #[cfg(not(windows))]
        environment.insert("TMPDIR".into(), temp);
        let pipes = service.launch(Launch {
            plugin_id: binding.plugin_id.clone(), instance_id: binding.instance_id.clone(),
            executable,
            args: vec!["--mono-host-js-worker".into()],
            cwd: std::env::current_dir().map_err(|e| e.to_string())?,
            environment: Some(environment), plugin_memory_mib: None, timeout: Duration::from_secs(5),
        }, Arc::new(move || [&runtime, &lease].into_iter()
            .all(|lease| lease.upgrade().is_some_and(|live| live.load(Ordering::Acquire)))))?;
        let wire = Wire::new(pipes.stdin);
        let receiver = wire.clone();
        std::thread::spawn(move || receiver.read(BufReader::new(pipes.stdout), "host", Arc::new(move |method,input| Ok(host(method,input)))));
        let plugin = binding.plugin_id.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(pipes.stderr).lines().map_while(Result::ok) {
                crate::plugin_host::runtime_log::write("info", "plugin-host-js", format_args!("[host-js:{plugin}] {line}"));
            }
        });
        let result = Self { child: pipes.child, wire };
        let source = String::from_utf8(source).map_err(|_| "QuickJS entry is not UTF-8")?;
        result.wire.ask("init", "", json!({"source":source,"methods":&*methods,"mediaAllowed":media_allowed}), Duration::from_secs(10))?;
        Ok(result)
    }
    pub fn is_stopped(&self) -> bool {
        !self.wire.alive.load(Ordering::Acquire) || !self.child.is_running().unwrap_or(false)
    }
    pub fn call(&self, method: &str, input: Value, timeout: Duration) -> Reply {
        self.wire.ask("call", method, input, timeout)
    }
    pub fn call_cancelable(&self,method:&str,input:Value,timeout:Duration,cancelled:Arc<AtomicBool>)->Reply{
        self.wire.ask_cancelable("call",method,input,timeout,Some(cancelled))
    }
    pub fn start_plugin(&self) -> Result<(), String> {
        self.wire.ask("call", "onStart", Value::Null, Duration::from_secs(10)).map(|_| ())
    }
}

impl Drop for Process {
    fn drop(&mut self) { let _ = self.child.stop(Duration::from_secs(2)); }
}

pub fn run() -> Result<(), String> {
    let mut reader = BufReader::new(io::stdin());
    let init = read_frame(&mut reader)?.ok_or("QuickJS init is missing")?;
    if init["kind"] != "init" { return Err("Invalid QuickJS init".into()); }
    let id = init["id"].as_str().ok_or("Invalid QuickJS init identifier")?.to_owned();
    let wire = Wire::new(io::stdout());
    let slot = Arc::new(Mutex::new(None::<Arc<ScriptWorker>>));
    let reader_wire = wire.clone();
    let reader_slot = slot.clone();
    let input = std::thread::spawn(move || reader_wire.read(reader, "call", Arc::new(move |method, input| {
        let worker = reader_slot.lock().map_err(|_| "QuickJS worker unavailable")?.clone().ok_or("QuickJS worker not ready")?;
        if method == "onStart" { worker.start_plugin().map(|_| Value::Null) }
        else { worker.call(&method, input, Duration::from_secs(20)) }
    })));
    let upstream = wire.clone();
    let host: HostRequest = Arc::new(move |method, input| {
        let timeout = input["__monoHostOptions"]["timeoutMs"].as_u64().filter(|value|(1000..=30_000).contains(value)).unwrap_or(5000);
        upstream.ask("host", &method, input, Duration::from_millis(timeout+2000)).unwrap_or_else(|error|
            json!({"ok":false,"error":{"code":"service-unavailable","message":error}}))
    });
    let result = (|| -> Result<(), String> {
        let media_allowed = init["input"]["mediaAllowed"].as_bool().ok_or("Missing HTTP worker capabilities")?;
        let server = crate::plugin_host::http_server::worker::Server::new(host)?;
        let request = server.host_request();
        let methods: Vec<String> = serde_json::from_value(init["input"]["methods"].clone()).map_err(|e| e.to_string())?;
        let source = init["input"]["source"].as_str().ok_or("QuickJS source is missing")?.as_bytes().to_vec();
        let live = wire.clone();
        let (worker,mode) = ScriptWorker::start_http(source, methods.into(), move |_| live.alive.load(Ordering::Acquire), Some(request), media_allowed)?;
        let worker = Arc::new(worker);
        server.attach_worker(worker.clone(),mode)?;
        *slot.lock().map_err(|_| "QuickJS worker unavailable")? = Some(worker);
        Ok(())
    })();
    wire.reply(&id, result.map(|_| Value::Null));
    if slot.lock().map_err(|_| "QuickJS worker unavailable")?.is_none() { return Err("QuickJS worker initialization failed".into()); }
    let _ = input.join();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn http_fixture(method:&str,params:&Value)->Option<Value>{
        if method!="services.call"||params["serviceId"]!="mono.http-server"{return None;}
        let value=match params["method"].as_str(){
            Some("reserveListener")=>json!({"listenerId":"0123456789abcdef0123456789abcdef"}),
            Some("registerListener"|"releaseListener")=>Value::Null,
            Some("listeners")=>json!([]),
            _=>return Some(json!({"ok":false,"error":{"message":"Unexpected HTTP service call"}})),
        };
        Some(json!({"ok":true,"data":value}))
    }
    #[test]
    #[ignore = "requires the local HTTP worker"]
    fn managed_process_prepares_seek_audio() {
        let executable=std::env::var_os("MONO_TEST_HTTP_WORKER").expect("test worker executable");
        // A four-second, mono PCM silence fixture, not user or third-party music.
        let sample_len=8000u32*4*2;
        let mut wav=Vec::new();
        wav.extend_from_slice(b"RIFF");wav.extend_from_slice(&(36+sample_len).to_le_bytes());wav.extend_from_slice(b"WAVEfmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());wav.extend_from_slice(&1u16.to_le_bytes());wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&8000u32.to_le_bytes());wav.extend_from_slice(&16000u32.to_le_bytes());wav.extend_from_slice(&2u16.to_le_bytes());wav.extend_from_slice(&16u16.to_le_bytes());
        wav.extend_from_slice(b"data");wav.extend_from_slice(&sample_len.to_le_bytes());wav.resize(44+sample_len as usize,0);
        let path=std::env::temp_dir().join(format!("mono-seek-silence-{}.wav",uuid::Uuid::new_v4()));
        std::fs::write(&path,&wav).expect("write silence fixture");
        let service=Arc::new(Service::default());let runtime=Arc::new(AtomicBool::new(true));let lease=Arc::new(AtomicBool::new(true));
        let binding=Binding {plugin_id:"org.test.http-seek".into(),instance_id:uuid::Uuid::new_v4().to_string(),revision:"fixture".into()};
        let script=br#"
            let info, prepared;
            export async function onStart(){
                info=await http.listen({host:'127.0.0.1',port:0});
                const result=JSON.parse(await hostRequest('services.call',JSON.stringify({serviceId:'mono.audio-transcode-host-service',method:'prepareStream',params:{source:{trackId:1},options:{seek:1,speed:1,normalize:false}}})));
                if(!result.ok)throw Error(result.error.message);prepared=result.data;
                const denied=JSON.parse(await hostRequest('media.transcodePlan',JSON.stringify({key:prepared.key})));
                if(denied.ok)throw Error('Script must not redeem private plan metadata');
            }
            export function connection(){return info;}
            export function handleControl(){return {status:200,body:'{}'};}
            export function openMedia(){return {kind:'transcoded',key:prepared.key};}
        "#.to_vec();
        let methods=vec!["connection".into(),"handleControl".into(),"openMedia".into()].into();
        let fixture_path=path.clone();
        let process=Process::launch_at(&service,&binding,script,methods,Arc::downgrade(&runtime),Arc::downgrade(&lease),
            Arc::new(move |method,params|{
                if let Some(reply)=http_fixture(&method,&params){return reply;}
                if method=="services.call" && params["serviceId"]=="mono.audio-transcode-host-service" && params["method"]=="prepareStream" && params["params"]["source"]["trackId"]==1 {
                    json!({"ok":true,"data":{"key":"0123456789abcdef0123456789abcdef","preflight":true}})
                }else if method=="media.transcodePlan" && params["key"]=="0123456789abcdef0123456789abcdef" {
                    json!({"ok":true,"data":{"path":fixture_path,"options":{"seek":1,"speed":1,"normalize":false},"preflight":true}})
                }else{json!({"ok":false,"error":{"message":"Unexpected host call"}})}
            }),true,executable.into()).expect("managed media worker");
        process.start_plugin().expect("start plugin");
        let info=process.call("connection",json!({}),Duration::from_secs(5)).expect("connection");
        let origin=info["localOrigin"].as_str().unwrap();
        let url=format!("{origin}/api/v1/seek/0123456789abcdef0123456789abcdef.mp3?access_token={}",info["mediaToken"].as_str().unwrap());
        let client=reqwest::blocking::Client::builder().no_proxy().timeout(Duration::from_secs(25)).build().unwrap();
        let response=client.head(&url).send().expect("prepare seek");
        assert_eq!(response.status(),reqwest::StatusCode::OK,"Seek HEAD failed");
        let length=response.headers()["content-length"].to_str().unwrap().parse::<usize>().unwrap();
        assert!(length>1000,"Rust MP3 output was empty");
        let response=client.get(&url).header("Range","bytes=0-15").send().unwrap();
        assert_eq!(response.status(),reqwest::StatusCode::PARTIAL_CONTENT);
        assert_eq!(response.bytes().unwrap().len(),16);
        lease.store(false,Ordering::Release);drop(process);
        let _=std::fs::remove_file(path);
    }
    #[test]
    #[ignore = "requires the local host_js_http_worker example executable"]
    fn managed_process_owns_http_listener_and_stops() {
        let executable=std::env::var_os("MONO_TEST_HTTP_WORKER").expect("test worker executable");
        let service=Arc::new(Service::default());
        let runtime=Arc::new(AtomicBool::new(true));
        let lease=Arc::new(AtomicBool::new(true));
        let binding=Binding {plugin_id:"org.test.http".into(),instance_id:uuid::Uuid::new_v4().to_string(),revision:"fixture".into()};
        let script=br#"
            let info;
            export async function onStart(){info=await http.listen({host:'127.0.0.1',port:0});}
            export function connection(){return info;}
            export function handleHttp(){return {status:200,headers:{'content-type':'text/plain'},stream:true};}
            let read=false;
            export function readHttp(){if(read)return {done:true};read=true;return {done:false,data:'b2s='};}
            export function cancelHttp(){return null;}
        "#.to_vec();
        let methods=vec!["connection".into(),"handleHttp".into(),"readHttp".into(),"cancelHttp".into()].into();
        let process=Process::launch_at(&service,&binding,script,methods,Arc::downgrade(&runtime),Arc::downgrade(&lease),
            Arc::new(|method,params|http_fixture(&method,&params).unwrap_or_else(||json!({"ok":false,"error":{"message":"Unexpected host call"}}))),true,executable.into()).expect("managed worker");
        process.start_plugin().expect("start plugin");
        let info=process.call("connection",json!({}),Duration::from_secs(5)).expect("connection");
        assert_ne!(info["pid"].as_u64(),Some(u64::from(std::process::id())));
        let origin=info["localOrigin"].as_str().unwrap();
        let client=reqwest::blocking::Client::builder().no_proxy().timeout(Duration::from_secs(5)).build().unwrap();
        assert_eq!(client.get(origin).send().unwrap().text().unwrap(),"ok");
        let addr=origin.trim_start_matches("http://").parse::<std::net::SocketAddr>().unwrap();
        lease.store(false,Ordering::Release);
        drop(process);
        let until=std::time::Instant::now()+Duration::from_secs(4);
        while std::net::TcpStream::connect_timeout(&addr,Duration::from_millis(100)).is_ok() {
            assert!(std::time::Instant::now()<until,"managed HTTP listener was not stopped");
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}
