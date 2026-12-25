use rquickjs::{function::{Async, Func, Opt}, AsyncContext, CatchResultExt, Error, Function};
use serde_json::Value;
use std::{cell::RefCell, collections::BTreeMap, rc::Rc, sync::Arc, time::{Duration, Instant}};
use tokio::sync::{oneshot, Semaphore};

pub(crate) type HostRequest = Arc<dyn Fn(String, Value) -> Value + Send + Sync>;

pub(super) async fn install(context: &AsyncContext, request: HostRequest) -> Result<(), String> {
    let capacity = Arc::new(Semaphore::new(12));
    context.with(|ctx| {
        let result = (|| {
            let function = Function::new(ctx.clone(), Async(move |method: String, json: String, options: Opt<String>| {
                let request = request.clone();
                let permit = capacity.clone().try_acquire_owned();
                async move {
                    if json.len() > 1024 * 1024 {
                        return Err(Error::new_from_js_message("request", "JSON", "Host request exceeds the size limit"));
                    }
                    let mut params: Value = serde_json::from_str(&json)
                        .map_err(|_| Error::new_from_js_message("request", "JSON", "Invalid host parameters"))?;
                    if let Some(options) = options.0 {
                        if options.len()>1024 { return Err(Error::new_from_js_message("request","JSON","Invalid host request options")); }
                        let options: Value = serde_json::from_str(&options).map_err(|_| Error::new_from_js_message("request","JSON","Invalid host request options"))?;
                        params = serde_json::json!({"__monoHostOptions":options,"params":params});
                    }
                    let permit = permit
                        .map_err(|_| Error::new_from_js_message("request", "JSON", "Host request queue is full"))?;
                    tokio::task::spawn_blocking(move || {
                        let _permit = permit;
                        request(method, params).to_string()
                    }).await
                        .map_err(|_| Error::new_from_js_message("request", "JSON", "Host request failed"))
                }
            }))?;
            ctx.globals().set("hostRequest", function)?;
            ctx.globals().set("monoWriteLog", Func::from(|message: String| {
                if message.len() <= 4096 {
                    if let Ok(record) = serde_json::from_str::<Value>(&message) {
                        eprintln!("[host-js-plugin] {record}");
                    }
                }
            }))?;
            super::crypto::install(&ctx)?;
            install_timers(&ctx)?;
            ctx.globals().set("monoParseUrl", Func::from(parse_url))?;
            let origin = Instant::now();
            ctx.globals().set("monoMonotonicMs", Func::from(move || origin.elapsed().as_secs_f64() * 1000.0))?;
            ctx.eval::<(), _>(include_str!("fetch.js"))?;
            ctx.eval::<(), _>(include_str!("web-http.js"))
        })();
        result.catch(&ctx).map_err(|error| error.to_string())
    }).await
}

// Pending delays belong to a single VM and are cancelled when the VM stops.
fn install_timers(ctx: &rquickjs::Ctx<'_>) -> rquickjs::Result<()> {
    let timers = Rc::new(RefCell::new(BTreeMap::<u32, oneshot::Sender<()>>::new()));
    let pending = timers.clone();
    ctx.globals().set("__monoScheduleTimer", Function::new(ctx.clone(), Async(move |id: u32, delay: u32| {
        let pending = pending.clone();
        async move {
            let (sender, mut cancel) = oneshot::channel();
            {
                let mut timers = pending.borrow_mut();
                if timers.len() >= 256 || timers.contains_key(&id) {
                    return Err(Error::new_from_js_message("timer", "timer", "Too many pending timers"));
                }
                timers.insert(id, sender);
            }
            let elapsed = tokio::select! {
                _ = tokio::time::sleep(Duration::from_millis(u64::from(delay.max(1)))) => true,
                _ = &mut cancel => false,
            };
            pending.borrow_mut().remove(&id);
            Ok(elapsed)
        }
    }))?)?;
    ctx.globals().set("__monoCancelTimer", Function::new(ctx.clone(), move |id: u32| {
        if let Some(cancel) = timers.borrow_mut().remove(&id) {
            let _ = cancel.send(());
        }
    })?)?;
    ctx.eval::<(), _>(include_str!("timers.js"))
}

fn parse_url(input: String, base: Opt<Option<String>>) -> rquickjs::Result<String> {
    let result = match base.0.flatten() {
        Some(base) => reqwest::Url::parse(&base).and_then(|base| base.join(&input)),
        None => reqwest::Url::parse(&input),
    };
    let url = result.map_err(|_| Error::new_from_js_message("URL", "URL", "Invalid URL"))?;
    let hostname = url.host_str().unwrap_or_default();
    let host = url.port().map_or_else(|| hostname.into(), |port| format!("{hostname}:{port}"));
    Ok(serde_json::json!({
        "protocol": format!("{}:", url.scheme()),
        "origin": url.origin().ascii_serialization(),
        "hostname": hostname,
        "host": host,
        "port": url.port().map(|port| port.to_string()).unwrap_or_default(),
        "pathname": url.path(),
        "query": url.query().unwrap_or_default(),
        "hash": url.fragment().map(|value| format!("#{value}")).unwrap_or_default(),
        "username": url.username(),
        "password": url.password().unwrap_or_default()
    }).to_string())
}
