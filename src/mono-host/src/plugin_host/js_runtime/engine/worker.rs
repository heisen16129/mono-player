use super::{host, install_http, install_text_helpers, HostRequest, HttpMode, ScriptModule};
use reqwest::Url;
use rquickjs::{AsyncContext, AsyncRuntime};
use serde_json::Value;
use std::{
    cell::Cell,
    future::{poll_fn, Future},
    rc::Rc,
    sync::{atomic::{AtomicBool,Ordering},mpsc as reply, Arc},
    thread,
    time::{Duration, Instant},
};
use tokio::{sync::mpsc, task::JoinSet};

// Eight HTTP exchanges leave room for cancellation and response cleanup.
const MAX_CONCURRENT: usize = 12;
const START_TIMEOUT: Duration = Duration::from_secs(5);
const JS_TURN_TIMEOUT: Duration = Duration::from_millis(250);

type CallResult = Result<Value, String>;

struct Call {
    method: String,
    input: Value,
    lifecycle: bool,
    deadline: Instant,
    cancelled: Option<Arc<AtomicBool>>,
    reply: reply::SyncSender<CallResult>,
}

/// Owns one in-process execution thread and one QuickJS instance.
pub struct ScriptWorker {
    calls: mpsc::Sender<Call>,
}

impl ScriptWorker {
    pub fn start(
        source: Vec<u8>,
        methods: Arc<[String]>,
        authorize: impl Fn(&Url) -> bool + Send + Sync + 'static,
        host_request: Option<HostRequest>,
    ) -> Result<Self, String> {
        Self::start_with_limits(source, methods, authorize, host_request, 32*1024*1024, 512*1024, None).map(|(worker,_)| worker)
    }
    // HTTP providers use the Web-standard SDK and may validate deep JSON schemas.
    // Increase only the independently owned process's bounded VM budget.
    pub fn start_http(source: Vec<u8>, methods: Arc<[String]>,
        authorize: impl Fn(&Url) -> bool + Send + Sync + 'static, host_request: Option<HostRequest>, media_allowed: bool) -> Result<(Self,HttpMode),String> {
        let (worker, mode) = Self::start_with_limits(source, methods, authorize, host_request, 64*1024*1024, 4*1024*1024, Some(media_allowed))?;
        Ok((worker, mode.ok_or("HTTP dispatch mode is unavailable")?))
    }
    fn start_with_limits(source: Vec<u8>, methods: Arc<[String]>,
        authorize: impl Fn(&Url) -> bool + Send + Sync + 'static, host_request: Option<HostRequest>,
        memory:usize,stack:usize,http_media_allowed:Option<bool>) -> Result<(Self,Option<HttpMode>),String> {
        let (calls, queue) = mpsc::channel(MAX_CONCURRENT);
        let (ready, started) = reply::sync_channel(1);
        thread::Builder::new()
            .name("mono-host-js".into())
            .stack_size((stack*2).max(2*1024*1024))
            .spawn(move || {
                let runtime = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build();
                match runtime {
                    Ok(runtime) => tokio::task::LocalSet::new()
                        .block_on(&runtime, run(source, methods, authorize, host_request, queue, ready,memory,stack,http_media_allowed)),
                    Err(error) => {
                        let _ = ready.send(Err(error.to_string()));
                    }
                }
            })
            .map_err(|error| error.to_string())?;
        let mode = started
            .recv_timeout(START_TIMEOUT)
            .map_err(|_| "Script startup timed out or failed".to_owned())??;
        Ok((Self { calls }, mode))
    }

    pub fn is_stopped(&self) -> bool {
        self.calls.is_closed()
    }

    pub fn call(&self, method: &str, input: Value, timeout: Duration) -> CallResult {
        self.send(method, input, timeout, false,None)
    }

    pub fn call_cancelable(&self,method:&str,input:Value,timeout:Duration,cancelled:Arc<AtomicBool>)->CallResult{
        self.send(method,input,timeout,false,Some(cancelled))
    }

    pub fn start_plugin(&self) -> Result<(), String> {
        self.send("onStart", Value::Null, START_TIMEOUT, true,None).map(|_| ())
    }

    fn send(&self, method: &str, input: Value, timeout: Duration, lifecycle: bool,cancelled:Option<Arc<AtomicBool>>) -> CallResult {
        let deadline = Instant::now()
            .checked_add(timeout)
            .ok_or("Invalid script timeout")?;
        let (reply, result) = reply::sync_channel(1);
        self.calls
            .try_send(Call {
                method: method.into(),
                input,
                lifecycle,
                deadline,
                cancelled:cancelled.clone(),
                reply,
            })
            .map_err(|error| match error {
                mpsc::error::TrySendError::Full(_) => "Script call queue is full",
                mpsc::error::TrySendError::Closed(_) => "Script worker has stopped",
            })?;
        loop{
            if cancelled.as_ref().is_some_and(|flag|flag.load(Ordering::Acquire)){return Err("Script call cancelled".into());}
            let remaining=deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero(){return Err("Script call timed out".into());}
            let wait=if cancelled.is_some(){remaining.min(Duration::from_millis(20))}else{remaining};
            match result.recv_timeout(wait){
                Ok(value)=>return value,
                Err(reply::RecvTimeoutError::Timeout)=>continue,
                Err(reply::RecvTimeoutError::Disconnected)=>return Err("Script worker has stopped".into()),
            }
        }
    }
}

async fn run(
    source: Vec<u8>,
    methods: Arc<[String]>,
    authorize: impl Fn(&Url) -> bool + Send + Sync + 'static,
    host_request: Option<HostRequest>,
    mut queue: mpsc::Receiver<Call>,
    ready: reply::SyncSender<Result<Option<HttpMode>, String>>,
    memory:usize,stack:usize,http_media_allowed:Option<bool>,
) {
    let turn_deadline = Rc::new(Cell::new(Instant::now()));
    let drive_jobs = host_request.is_some();
    let (script, runtime, mode) = match initialize(source, &methods, authorize, host_request, turn_deadline.clone(),memory,stack,http_media_allowed).await {
        Ok((script, runtime, mode)) => (Rc::new(script), runtime, mode),
        Err(error) => {
            let _ = ready.send(Err(error));
            return;
        }
    };
    if ready.send(Ok(mode)).is_err() {
        return;
    }
    let driver = drive_jobs.then(|| {
        let turn_deadline = turn_deadline.clone();
        tokio::task::spawn_local(async move { limit_turns(&turn_deadline, runtime.drive()).await })
    });
    let mut pending = JoinSet::new();
    loop {
        if pending.len() == MAX_CONCURRENT {
            let _ = pending.join_next().await;
        }
        let Some(call) = queue.recv().await else {
            break;
        };
        while pending.try_join_next().is_some() {}
        let script = script.clone();
        let turn_deadline = turn_deadline.clone();
        pending.spawn_local(async move {
            let control_id = (call.method == "handleControl" && call.input["method"] == "GET")
                .then(|| uuid::Uuid::new_v4().simple().to_string());
            let remaining = call.deadline.saturating_duration_since(Instant::now());
            let result = if remaining.is_zero() {
                Err("Script call timed out".into())
            } else if call.cancelled.as_ref().is_some_and(|flag|flag.load(Ordering::Acquire)) {
                Err("Script call cancelled".into())
            } else {
                tokio::select!{
                    result=tokio::time::timeout(remaining,limit_turns(&turn_deadline,script.call(&call.method,&call.input,call.lifecycle,control_id.as_deref())))=>result.unwrap_or_else(|_|Err("Script call timed out".into())),
                    _=wait_cancelled(call.cancelled.as_ref())=>Err("Script call cancelled".into()),
                }
            };
            if let Some(id) = control_id {
                let abort = result.is_err();
                let _ = tokio::time::timeout(JS_TURN_TIMEOUT,
                    limit_turns(&turn_deadline, script.finish_control(&id, abort))).await;
            }
            let _ = call.reply.send(result);
        });
    }
    pending.shutdown().await;
    if let Some(driver) = driver {
        let _ = tokio::time::timeout(
            Duration::from_secs(1),
            limit_turns(&turn_deadline, script.call("onStop", &Value::Null, true, None)),
        ).await;
        driver.abort();
        let _ = driver.await;
    }
}

async fn wait_cancelled(flag:Option<&Arc<AtomicBool>>){
    if let Some(flag)=flag{while !flag.load(Ordering::Acquire){tokio::time::sleep(Duration::from_millis(20)).await;}}
    else{std::future::pending::<()>().await;}
}

async fn initialize(
    source: Vec<u8>,
    methods: &[String],
    authorize: impl Fn(&Url) -> bool + Send + Sync + 'static,
    host_request: Option<HostRequest>,
    turn_deadline: Rc<Cell<Instant>>,
    memory:usize,stack:usize,http_media_allowed:Option<bool>,
) -> Result<(ScriptModule, AsyncRuntime, Option<HttpMode>), String> {
    let runtime = AsyncRuntime::new().map_err(|error| error.to_string())?;
    runtime.set_memory_limit(memory).await;
    runtime.set_max_stack_size(stack).await;
    let interrupt = turn_deadline.clone();
    runtime
        .set_interrupt_handler(Some(Box::new(move || Instant::now() >= interrupt.get())))
        .await;
    let context = AsyncContext::full(&runtime)
        .await
        .map_err(|error| error.to_string())?;
    install_text_helpers(&context)
        .await
        .map_err(|error| error.to_string())?;
    limit_turns(&turn_deadline, install_http(&context, authorize)).await?;
    tokio::time::timeout(
        START_TIMEOUT,
        limit_turns(
            &turn_deadline,
            async {
                if let Some(request) = host_request {
                    host::install(&context, request).await?;
                }
                let script = ScriptModule::load(context, "entry.mjs", &source).await?;
                script.check_exports(methods).await?;
                let mode = match http_media_allowed { Some(allowed) => Some(script.http_mode(allowed).await?), None => None };
                Ok((script, runtime, mode))
            },
        ),
    )
    .await
    .map_err(|_| "Script initialization timed out".to_owned())?
}

async fn limit_turns<T>(deadline: &Cell<Instant>, future: impl Future<Output = T>) -> T {
    let mut future = std::pin::pin!(future);
    poll_fn(|cx| {
        deadline.set(Instant::now() + JS_TURN_TIMEOUT);
        future.as_mut().poll(cx)
    })
    .await
}































