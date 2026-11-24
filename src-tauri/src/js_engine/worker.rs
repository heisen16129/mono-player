use super::{install_http, install_text_helpers, ScriptModule};
use reqwest::Url;
use rquickjs::{AsyncContext, AsyncRuntime};
use serde_json::Value;
use std::{
    cell::Cell,
    future::{poll_fn, Future},
    rc::Rc,
    sync::mpsc as reply,
    thread,
    time::{Duration, Instant},
};
use tokio::{sync::mpsc, task::JoinSet};

const MAX_CONCURRENT: usize = 8;
const START_TIMEOUT: Duration = Duration::from_secs(5);
const JS_TURN_TIMEOUT: Duration = Duration::from_millis(250);

type CallResult = Result<Value, String>;

struct Call {
    method: String,
    input: Value,
    deadline: Instant,
    reply: reply::SyncSender<CallResult>,
}

/// Owns one in-process execution thread and one QuickJS instance.
pub struct ScriptWorker {
    calls: mpsc::Sender<Call>,
}

impl ScriptWorker {
    pub fn start(
        source: Vec<u8>,
        authorize: impl Fn(&Url) -> bool + Send + 'static,
    ) -> Result<Self, String> {
        let (calls, queue) = mpsc::channel(MAX_CONCURRENT);
        let (ready, started) = reply::sync_channel(1);
        thread::Builder::new()
            .name("mono-host-js".into())
            .spawn(move || {
                let runtime = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build();
                match runtime {
                    Ok(runtime) => tokio::task::LocalSet::new()
                        .block_on(&runtime, run(source, authorize, queue, ready)),
                    Err(error) => {
                        let _ = ready.send(Err(error.to_string()));
                    }
                }
            })
            .map_err(|error| error.to_string())?;
        started
            .recv_timeout(START_TIMEOUT)
            .map_err(|_| "Script startup timed out or failed".to_owned())??;
        Ok(Self { calls })
    }

    pub(crate) fn is_stopped(&self) -> bool {
        self.calls.is_closed()
    }

    pub fn call(&self, method: &str, input: Value, timeout: Duration) -> CallResult {
        let deadline = Instant::now()
            .checked_add(timeout)
            .ok_or("Invalid script timeout")?;
        let (reply, result) = reply::sync_channel(1);
        self.calls
            .try_send(Call {
                method: method.into(),
                input,
                deadline,
                reply,
            })
            .map_err(|error| match error {
                mpsc::error::TrySendError::Full(_) => "Script call queue is full",
                mpsc::error::TrySendError::Closed(_) => "Script worker has stopped",
            })?;
        result
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .map_err(|error| match error {
                reply::RecvTimeoutError::Timeout => "Script call timed out",
                reply::RecvTimeoutError::Disconnected => "Script worker has stopped",
            })?
    }
}

async fn run(
    source: Vec<u8>,
    authorize: impl Fn(&Url) -> bool + 'static,
    mut queue: mpsc::Receiver<Call>,
    ready: reply::SyncSender<Result<(), String>>,
) {
    let turn_deadline = Rc::new(Cell::new(Instant::now()));
    let script = match initialize(source, authorize, turn_deadline.clone()).await {
        Ok(script) => Rc::new(script),
        Err(error) => {
            let _ = ready.send(Err(error));
            return;
        }
    };
    if ready.send(Ok(())).is_err() {
        return;
    }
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
            let remaining = call.deadline.saturating_duration_since(Instant::now());
            let result = if remaining.is_zero() {
                Err("Script call timed out".into())
            } else {
                tokio::time::timeout(
                    remaining,
                    limit_turns(&turn_deadline, script.call(&call.method, &call.input)),
                )
                .await
                .unwrap_or_else(|_| Err("Script call timed out".into()))
            };
            let _ = call.reply.send(result);
        });
    }
    pending.shutdown().await;
}

async fn initialize(
    source: Vec<u8>,
    authorize: impl Fn(&Url) -> bool + 'static,
    turn_deadline: Rc<Cell<Instant>>,
) -> Result<ScriptModule, String> {
    let runtime = AsyncRuntime::new().map_err(|error| error.to_string())?;
    runtime.set_memory_limit(32 * 1024 * 1024).await;
    runtime.set_max_stack_size(512 * 1024).await;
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
    install_http(&context, authorize).await?;
    tokio::time::timeout(
        START_TIMEOUT,
        limit_turns(
            &turn_deadline,
            ScriptModule::load(context, "entry.mjs", &source),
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































