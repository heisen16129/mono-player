//! Isolated HTTP data plane. Authorization and listener ownership are registered with mono.http-server.
mod source;
mod transcode;
use source::{Media, Selection};
use super::transport::{self,Scope,Listener};
use crate::plugin_host::js_runtime::engine::{HostRequest, HttpMode, ScriptWorker};
use axum::{body::{Body, Bytes}, extract::{ConnectInfo, State}, http::{header, HeaderMap, HeaderValue, Method, StatusCode}, response::{IntoResponse, Response}, routing::any, Router};
use serde_json::{json, Value};
use std::{collections::HashMap, io::SeekFrom, net::{IpAddr, SocketAddr}, path::{Path, PathBuf}, sync::{atomic::{AtomicBool, AtomicU64, Ordering}, Arc, Mutex, OnceLock}, time::{Duration, Instant}};
use tokio::{io::{AsyncReadExt, AsyncSeekExt}, sync::{broadcast, Semaphore, OwnedSemaphorePermit}};
use base64::{engine::general_purpose::STANDARD, Engine};

struct Inner {
    host: HostRequest,
    mode: OnceLock<HttpMode>,
    lan: AtomicBool,
    timeout_ms: AtomicU64,
    permits: Arc<Semaphore>,
    worker: OnceLock<Arc<ScriptWorker>>,
    control_token: String,
    media_token: String,
    events: broadcast::Sender<Value>,
    media_port: Mutex<Option<u16>>,
    runtime: tokio::runtime::Handle,
    transcodes: Arc<transcode::Transcodes>,
    prepared: Mutex<HashMap<String, (PathBuf, Instant)>>,
    alive: AtomicBool,
    generation: AtomicU64,
    listener: Mutex<Option<Registration>>,
}
struct Registration { key:String, _listener:Listener }
pub struct Server { inner: Arc<Inner> }
fn token() -> String { format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple()) }
impl Server {
    pub fn new(host: HostRequest) -> Result<Self, String> {
        let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|e| e.to_string())?;
        let inner = Arc::new(Inner {
            host, mode: OnceLock::new(), lan: AtomicBool::new(false), timeout_ms: AtomicU64::new(6_000), permits: Arc::new(Semaphore::new(8)), worker: OnceLock::new(),
            control_token: token(), media_token: token(), events: broadcast::channel(64).0,
            media_port: Mutex::new(None), runtime: runtime.handle().clone(),
            transcodes: Arc::default(), prepared: Mutex::default(), alive: AtomicBool::new(false),
            generation: AtomicU64::new(0), listener: Mutex::new(None),
        });
        std::thread::spawn(move || runtime.block_on(std::future::pending::<()>()));
        Ok(Self { inner })
    }
    pub fn host_request(&self) -> HostRequest {
        let inner = self.inner.clone();
        Arc::new(move |method, params| {
            let result = match method.as_str() {
                "http.listen" => inner.listen(params),
                "http.describe" => inner.describe(),
                "http.close" => inner.close(),
                "media.prepareTrack" if inner.media_enabled() => inner.prepare(params),
                // Plan metadata is for the Rust HTTP responder, not the script.
                "media.track" | "media.cover" | "media.releaseCover" | "media.transcodePlan" => Err("Media metadata is reserved for HTTP workers".into()),
                "media.prepareTrack" => Err("HTTP media access is unavailable".into()),
                "http.events.publish" if inner.media_enabled() => { let _ = inner.events.send(params["data"].clone()); Ok(Value::Null) }
                "http.events.publish" => Err("HTTP media events are unavailable".into()),
                _ => return (inner.host)(method, params),
            };
            result.map(|data| json!({"ok":true,"data":data})).unwrap_or_else(|error|
                json!({"ok":false,"error":{"code":"service-unavailable","message":error}}))
        })
    }
    pub fn attach_worker(self, worker: Arc<ScriptWorker>, mode: HttpMode) -> Result<(), String> {
        self.inner.worker.set(worker).map_err(|_| "QuickJS worker already started".to_owned())?;
        self.inner.mode.set(mode).map_err(|_| "HTTP dispatch mode is already set".into())
    }
}
impl Inner {
    fn media_enabled(&self) -> bool { self.mode.get() == Some(&HttpMode::Media) }
    fn listen(self: &Arc<Self>, params: Value) -> Result<Value, String> {
        if self.mode.get().is_none() { return Err("Start the HTTP listener from onStart after module initialization".into()); }
        let scope=Scope::parse(params["host"].as_str().unwrap_or_default())?;
        let requested=params["port"].as_u64().and_then(|p|u16::try_from(p).ok()).ok_or("Invalid HTTP port")?;
        let timeout_ms=params.get("requestTimeoutMs").map_or(Some(6_000),Value::as_u64)
            .filter(|value|(1000..=30_000).contains(value)).ok_or("Invalid HTTP request timeout")?;
        let mut current=self.media_port.lock().map_err(|_|"HTTP listener unavailable")?;
        if current.is_none(){
            // Reserve this endpoint with the actual authenticated Mono service
            // before binding. The socket and all route handling stay here.
            let reserved=self.broker("reserveListener",json!({"host":scope.host(),"port":requested}))?;
            let key=reserved["listenerId"].as_str().ok_or("HTTP server returned no listener identifier")?.to_owned();
            let bound=match transport::Bound::bind(scope,requested,&self.runtime){
                Ok(bound)=>bound,Err(error)=>{let _=self.release(&key);return Err(error);}
            };
            let port=bound.port;
            if let Err(error)=self.broker("registerListener",json!({"listenerId":key,"port":port,"pid":std::process::id()})){
                let _=self.release(&key);return Err(error);
            }
            let mut registration=match self.listener.lock(){
                Ok(lock)=>lock,Err(_)=>{let _=self.release(&key);return Err("HTTP listener unavailable".into());}
            };
            self.lan.store(scope==Scope::Lan,Ordering::Release);
            self.timeout_ms.store(timeout_ms,Ordering::Release);
            self.alive.store(true,Ordering::Release);
            let generation=self.generation.fetch_add(1,Ordering::AcqRel)+1;
            let inner=self.clone();
            let maintenance_inner=self.clone();
            let maintenance=self.runtime.spawn(async move{
                loop{tokio::time::sleep(Duration::from_secs(1)).await;maintenance_inner.transcodes.prune().await;}
            });
            let router=Router::new().fallback(any(http_request)).with_state(inner.clone());
            let stopped_key=key.clone();
            let listener=bound.serve(router,&self.runtime,move||{
                maintenance.abort();
                if inner.generation.load(Ordering::Acquire)==generation{
                    inner.alive.store(false,Ordering::Release);
                }
                std::thread::spawn(move||{let _=inner.release(&stopped_key);});
            });
            *registration=Some(Registration{key,_listener:listener});
            *current=Some(port);
        }else if current.is_some_and(|port|requested!=0&&requested!=port)||self.lan.load(Ordering::Acquire)!=(scope==Scope::Lan){
            return Err("Plugin already has an HTTP listener".into());
        }
        drop(current);
        self.describe()
    }
    fn broker(&self,method:&str,params:Value)->Result<Value,String>{
        let reply=(self.host)("services.call".into(),json!({"serviceId":super::SERVICE,"method":method,"params":params}));
        if reply["ok"]==true{Ok(reply["data"].clone())}
        else{Err(reply["error"]["message"].as_str().unwrap_or("HTTP server unavailable").to_owned())}
    }
    fn release(&self,key:&str)->Result<Value,String>{
        self.broker("releaseListener",json!({"listenerId":key}))
    }
    fn close(&self)->Result<Value,String>{
        let mut port=self.media_port.lock().map_err(|_|"HTTP listener unavailable")?;
        let registration=self.listener.lock().map_err(|_|"HTTP listener unavailable")?.take();
        self.alive.store(false,Ordering::Release);
        self.generation.fetch_add(1,Ordering::AcqRel);
        *port=None;
        if let Some(registration)=registration{
            let key=registration.key.clone();
            drop(registration); // releases the process-local socket/routes
            self.release(&key)?;
        }
        Ok(Value::Null)
    }
    fn describe(&self) -> Result<Value, String> {
        if !self.alive.load(Ordering::Acquire){return Err("Plugin HTTP listener not started".into());}
        let port = self.media_port.lock().map_err(|_| "HTTP listener unavailable")?.ok_or("Plugin HTTP listener not started")?;
        let addresses = if self.lan.load(Ordering::Acquire) { addresses(port, !self.media_enabled()) } else { Vec::new() };
        let mut description = json!({"localOrigin": format!("http://127.0.0.1:{port}"), "addresses": addresses, "port":port,"pid":std::process::id()});
        if self.media_enabled() {
            description["pathPrefix"] = json!("");
            description["controlOrigin"] = description["localOrigin"].clone();
            description["controlToken"] = json!(self.control_token);
            description["mediaToken"] = json!(self.media_token);
        }
        Ok(description)
    }
    fn prepare(&self, params: Value) -> Result<Value, String> {
        let reply = (self.host)("media.track".into(), params);
        if reply["ok"] != true { return Err(reply["error"]["message"].as_str().unwrap_or("Media track unavailable").into()); }
        let path = checked_path(&reply["data"]).ok_or("Invalid local media path")?;
        let key = uuid::Uuid::new_v4().simple().to_string();
        let mut prepared = self.prepared.lock().map_err(|_| "Media cache unavailable")?;
        let now = Instant::now();
        prepared.retain(|_, (_, until)| *until > now);
        if prepared.len() >= 512 { return Err("Too many prepared media tracks".into()); }
        prepared.insert(key.clone(), (path, now + Duration::from_secs(4 * 60 * 60)));
        Ok(json!({"key":key}))
    }
    fn call(&self, name: &str, input: Value, timeout: Duration) -> Result<Value, String> {
        self.worker.get().ok_or("QuickJS plugin is starting")?.call(name, input, timeout)
    }
    fn call_cancelable(&self, name: &str, input: Value, timeout: Duration, cancelled: Arc<AtomicBool>) -> Result<Value, String> {
        self.worker.get().ok_or("QuickJS plugin is starting")?.call_cancelable(name, input, timeout, cancelled)
    }
}

fn addresses(port: u16, physical_only: bool) -> Vec<String> {
    let mut ips = if_addrs::get_if_addrs().unwrap_or_default().into_iter().filter_map(|interface| match interface.ip() {
        IpAddr::V4(ip) if ip.is_private() && (!physical_only || !transport::virtual_adapter(&interface.name)) =>
            Some((ip, transport::virtual_adapter(&interface.name))),
        _ => None,
    }).collect::<Vec<_>>();
    ips.sort_by_key(|(ip, virtual_adapter)| (*virtual_adapter, !ip.is_private()));
    let mut seen = std::collections::HashSet::new();
    ips.into_iter().filter_map(|(ip,_)| seen.insert(ip).then(||format!("http://{ip}:{port}"))).collect()
}
fn allowed_origin(origin: &str) -> bool {
    if origin == "tauri://localhost" { return true; }
    reqwest::Url::parse(origin).is_ok_and(|url| {
        matches!(url.scheme(), "http" | "https") && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "tauri.localhost"))
            && url.path() == "/" && url.query().is_none() && url.fragment().is_none() && url.username().is_empty() && url.password().is_none()
    })
}
fn cors(response: &mut Response, origin: Option<HeaderValue>) {
    let headers = response.headers_mut();
    if let Some(origin) = origin {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(header::VARY, HeaderValue::from_static("Origin"));
        headers.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET, POST, DELETE, OPTIONS"));
        headers.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("Authorization, Content-Type, X-Fetch-Timeout-Ms"));
        headers.insert("access-control-allow-private-network", HeaderValue::from_static("true"));
    }
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum HttpRoute { Control, Media, Unknown }

fn route_for(peer: IpAddr, path: &str) -> Result<HttpRoute, StatusCode> {
    // Reserve the original speaker media routes. A media token must never
    // authorize a control route, nor may a LAN client spoof a loopback Host.
    if path.starts_with("/api/v1/") {
        return Ok(HttpRoute::Media);
    }
    if path == "/events" || path.starts_with("/watch/") || path.starts_with("/api/") {
        return if peer.is_loopback() { Ok(HttpRoute::Control) } else { Err(StatusCode::FORBIDDEN) };
    }
    Ok(HttpRoute::Unknown)
}
async fn http_request(State(inner): State<Arc<Inner>>, ConnectInfo(peer): ConnectInfo<SocketAddr>, request: axum::extract::Request) -> Response {
    if !inner.alive.load(Ordering::Acquire){return StatusCode::SERVICE_UNAVAILABLE.into_response();}
    if !inner.media_enabled() { return generic_request(inner, peer, request).await; }
    match route_for(peer.ip(), request.uri().path()) {
        Ok(HttpRoute::Control) => control_request(inner, request).await,
        Ok(HttpRoute::Media) => media_request(inner, peer, request).await,
        Ok(HttpRoute::Unknown) => StatusCode::NOT_FOUND.into_response(),
        Err(status) => status.into_response(),
    }
}
/// Dropping the HTTP future (client disconnect) cancels only its own waiter.
struct CancelOnDrop(Arc<AtomicBool>);
impl Drop for CancelOnDrop { fn drop(&mut self) { self.0.store(true, Ordering::Release); } }

async fn invoke_http(inner: Arc<Inner>, method: &'static str, input: Value, deadline: Instant, cancel_on_disconnect: bool) -> Result<Value,String> {
    let cancelled = Arc::new(AtomicBool::new(false));
    let _guard = cancel_on_disconnect.then(|| CancelOnDrop(cancelled.clone()));
    let remaining = deadline.saturating_duration_since(Instant::now());
    if remaining.is_zero() { return Err("HTTP exchange timed out".into()); }
    let task = tokio::task::spawn_blocking(move || {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() { return Err("HTTP exchange timed out".into()); }
        if cancel_on_disconnect { inner.call_cancelable(method,input,remaining,cancelled) }
        // Accepted write commands continue on page close, but still have
        // a bounded deadline. Cancelling a page must not stop the speaker.
        else { inner.call(method,input,remaining) }
    });
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),task)
        .await.map_err(|_|"HTTP exchange timed out".to_owned())?
        .map_err(|_|"HTTP exchange failed".to_owned())?
}

struct Exchange {
    inner: Arc<Inner>,
    id: String,
    deadline: Instant,
    idle_timeout: Duration,
    finished: bool,
    _permit: OwnedSemaphorePermit,
}
impl Exchange {
    async fn invoke(&self, method: &'static str, input: Value) -> Result<Value, String> {
        if !self.inner.alive.load(Ordering::Acquire){return Err("HTTP listener closed".into());}
        invoke_http(self.inner.clone(),method,input,self.deadline,true).await
    }
}
impl Drop for Exchange {
    fn drop(&mut self) {
        if self.finished { return; }
        let inner = self.inner.clone();
        let id = self.id.clone();
        std::thread::spawn(move || { let _ = inner.call("cancelHttp",json!({"id":id}),Duration::from_secs(2)); });
    }
}
fn hop_header(name: &str) -> bool {
    matches!(name,"connection"|"transfer-encoding"|"keep-alive"|"proxy-authenticate"|"proxy-authorization"|"te"|"trailer"|"upgrade"|"content-length")
}
async fn generic_request(inner: Arc<Inner>, peer: SocketAddr, request: axum::extract::Request) -> Response {
    let Ok(permit) = inner.permits.clone().try_acquire_owned() else {
        return (StatusCode::SERVICE_UNAVAILABLE, [(header::RETRY_AFTER,"1")]).into_response();
    };
    let (parts, body) = request.into_parts();
    let target = parts.uri.path_and_query().map(|v|v.as_str()).unwrap_or("/");
    if target.len() > 8192 { return StatusCode::URI_TOO_LONG.into_response(); }
    let timeout = Duration::from_millis(inner.timeout_ms.load(Ordering::Acquire));
    let mut exchange = Exchange { inner:inner.clone(), id:uuid::Uuid::new_v4().simple().to_string(),
        deadline:Instant::now()+timeout, idle_timeout:timeout, finished:false, _permit:permit };
    let mut headers = serde_json::Map::new();
    let mut size = 0;
    for (name,value) in &parts.headers {
        let Ok(value) = value.to_str() else { return StatusCode::BAD_REQUEST.into_response(); };
        size += name.as_str().len()+value.len();
        if size > 32 * 1024 { return StatusCode::REQUEST_HEADER_FIELDS_TOO_LARGE.into_response(); }
        headers.entry(name.as_str().to_owned()).and_modify(|old| {
            let combined = format!("{}, {}",old.as_str().unwrap_or_default(),value);
            *old = json!(combined);
        }).or_insert(json!(value));
    }
    let bytes = match tokio::time::timeout(timeout,axum::body::to_bytes(body,1024*1024)).await {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(_)) => return StatusCode::PAYLOAD_TOO_LARGE.into_response(),
        Err(_) => return StatusCode::REQUEST_TIMEOUT.into_response(),
    };
    let Ok(body) = String::from_utf8(bytes.to_vec()) else { return StatusCode::BAD_REQUEST.into_response(); };
    let input = json!({"id":exchange.id,"method":parts.method.as_str(),"path":target,"headers":headers,"body":body,"peer":peer.ip().to_string()});
    let output = match exchange.invoke("handleHttp",input).await {
        Ok(output) => output,
        Err(_) => return StatusCode::GATEWAY_TIMEOUT.into_response(),
    };
    let status = output["status"].as_u64().and_then(|v|u16::try_from(v).ok()).and_then(|v|StatusCode::from_u16(v).ok())
        .unwrap_or(StatusCode::BAD_GATEWAY);
    let mut reply = Response::builder().status(status);
    if let Some(headers) = output["headers"].as_object() {
        for (name,value) in headers {
            let name = name.to_ascii_lowercase();
            if !hop_header(&name) {
                if let Some(value)=value.as_str() { reply = reply.header(name,value); }
            }
        }
    }
    if output["stream"] != true || parts.method == Method::HEAD || status == StatusCode::NO_CONTENT || status == StatusCode::NOT_MODIFIED {
        if output["stream"] != true { exchange.finished = true; }
        return reply.body(Body::empty()).unwrap_or_else(|_|StatusCode::BAD_GATEWAY.into_response());
    }
    let stream = futures_util::stream::try_unfold(exchange, |mut exchange| async move {
        exchange.deadline = Instant::now()+exchange.idle_timeout;
        let result = exchange.invoke("readHttp",json!({"id":exchange.id})).await.map_err(std::io::Error::other)?;
        if result["done"] == true {
            exchange.finished = true;
            return Ok::<_,std::io::Error>(None);
        }
        let encoded = result["data"].as_str().ok_or_else(||std::io::Error::other("Invalid HTTP response chunk"))?;
        if encoded.len() > 90_000 { return Err(std::io::Error::other("HTTP response chunk exceeds limit")); }
        let bytes = STANDARD.decode(encoded).map_err(std::io::Error::other)?;
        if bytes.len()>65536 { return Err(std::io::Error::other("HTTP response chunk exceeds limit")); }
        Ok(Some((Bytes::from(bytes),exchange)))
    });
    reply.body(Body::from_stream(stream)).unwrap_or_else(|_|StatusCode::BAD_GATEWAY.into_response())
}

async fn control_request(inner: Arc<Inner>, request: axum::extract::Request) -> Response {
    let (parts, body) = request.into_parts();
    let origin = parts.headers.get(header::ORIGIN).cloned();
    let Some(port) = inner.media_port.lock().ok().and_then(|port| *port) else { return StatusCode::SERVICE_UNAVAILABLE.into_response() };
    let control_host = format!("127.0.0.1:{port}");
    if origin.as_ref().is_some_and(|value| !value.to_str().is_ok_and(allowed_origin))
        || parts.headers.get(header::HOST).and_then(|v|v.to_str().ok()) != Some(control_host.as_str()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = if parts.method == Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else if parts.headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v|v.strip_prefix("Bearer ")) != Some(inner.control_token.as_str()) {
        StatusCode::UNAUTHORIZED.into_response()
    } else if parts.method == Method::GET && parts.uri.path() == "/events" {
        let rx = inner.events.subscribe();
        let stream = futures_util::stream::unfold((rx,true), |(mut rx, first)| async move {
            if first { return Some((Ok::<_,std::convert::Infallible>(Bytes::from_static(b"\n")), (rx,false))); }
            let data = match rx.recv().await {
                Ok(value) => value.to_string() + "\n",
                Err(broadcast::error::RecvError::Lagged(_)) => "\n".into(),
                Err(_) => return None,
            };
            Some((Ok::<_, std::convert::Infallible>(Bytes::from(data)), (rx,false)))
        });
        Response::builder().header(header::CONTENT_TYPE, "application/x-ndjson")
            .body(Body::from_stream(stream)).unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
    } else if !matches!(parts.method, Method::GET | Method::POST | Method::DELETE) {
        StatusCode::METHOD_NOT_ALLOWED.into_response()
    } else if parts.uri.to_string().len() > 8192 {
        StatusCode::URI_TOO_LONG.into_response()
    } else {
        let timeout_ms = parts.headers.get("x-fetch-timeout-ms").map_or(
            Some(inner.timeout_ms.load(Ordering::Acquire)), |v| v.to_str().ok().and_then(|v|v.parse::<u64>().ok()));
        let Some(timeout_ms) = timeout_ms.filter(|v|(1..=30_000).contains(v)) else {
            let mut response = StatusCode::BAD_REQUEST.into_response(); cors(&mut response, origin); return response;
        };
        let deadline = Instant::now()+Duration::from_millis(timeout_ms);
        match tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),axum::body::to_bytes(body, 1024 * 1024)).await {
            Ok(Ok(body)) => match String::from_utf8(body.to_vec()) {
                Ok(body) => {
                    let input = json!({"method":parts.method.as_str(),"path":parts.uri.path_and_query().map(|v|v.as_str()).unwrap_or("/"),"body":body});
                    let result = invoke_http(inner, "handleControl", input, deadline, parts.method==Method::GET).await;
                    match result {
                        Ok(value) => {
                            let status = value["status"].as_u64().and_then(|x|u16::try_from(x).ok()).and_then(|x|StatusCode::from_u16(x).ok()).unwrap_or(StatusCode::BAD_GATEWAY);
                            (status, [(header::CONTENT_TYPE,"application/json; charset=utf-8")], value["body"].as_str().unwrap_or_default().to_owned()).into_response()
                        }
                        Err(error) if error.contains("timed out") =>
                            (StatusCode::GATEWAY_TIMEOUT, [(header::CONTENT_TYPE,"application/json")], json!({"success":false,"code":mono_ipc_protocol::ErrorCode::Timeout,"error":"HTTP request timed out"}).to_string()).into_response(),
                        Err(_) => StatusCode::BAD_GATEWAY.into_response(),
                    }
                }
                Err(_) => StatusCode::BAD_REQUEST.into_response(),
            },
            Ok(Err(_)) => StatusCode::PAYLOAD_TOO_LARGE.into_response(),
            Err(_) => StatusCode::REQUEST_TIMEOUT.into_response(),
        }
    };
    cors(&mut response, origin);
    response
}

#[derive(Clone)]
struct Route { registered: Arc<Inner> }
impl Route {
    fn alive(&self) -> bool { self.registered.alive.load(Ordering::Acquire) }
    fn port(&self) -> u16 { self.registered.media_port.lock().ok().and_then(|p|*p).unwrap_or(0) }
}
async fn revoked(route: Route) {
    while route.alive() { tokio::time::sleep(Duration::from_millis(50)).await; }
}

// Even a LAN client holding the session token may fetch only a specific opaque
// playback/proxy capability generated by the plugin, not sequential track IDs.
fn authorized_media(peer: IpAddr, path: &str, query: &str, token: &str) -> bool {
    let IpAddr::V4(peer) = peer else { return false };
    if !(peer.is_private() || peer.is_loopback() || peer.is_link_local()) { return false; }
    let params = reqwest::Url::parse(&format!("http://localhost/?{query}")).ok();
    let Some(params) = params else { return false };
    let mut tokens = params.query_pairs().filter(|(name,_)|name=="access_token");
    if !tokens.next().is_some_and(|(_, value)| {
        // Some speakers replace query separators with spaces; accept only the exact capability.
        value.split_ascii_whitespace().next() == Some(token)
    }) || tokens.next().is_some() { return false; }
    if peer.is_loopback() { return true; }
    let opaque = |key: &str| key.len() == 32 && key.bytes().all(|b|b.is_ascii_hexdigit());
    path.strip_prefix("/api/v1/streams/").is_some_and(opaque)
        || path.strip_prefix("/api/v1/seek/").and_then(|v|v.strip_suffix(".mp3")).is_some_and(opaque)
        || path.strip_prefix("/api/v1/proxy/").is_some_and(opaque)
}
async fn media_request(inner: Arc<Inner>, peer: SocketAddr, request: axum::extract::Request) -> Response {
    let route = Route { registered: inner };
    let (parts, _) = request.into_parts();
    if !matches!(parts.method, Method::GET | Method::HEAD) { return (StatusCode::METHOD_NOT_ALLOWED, [(header::ALLOW, "GET, HEAD")]).into_response(); }
    let path = parts.uri.path();
    let query = parts.uri.query().unwrap_or_default();
    if path.len() > 2048 || query.len() > 4096 { return StatusCode::URI_TOO_LONG.into_response(); }
    if !authorized_media(peer.ip(),path,query,&route.registered.media_token) { return StatusCode::FORBIDDEN.into_response(); }
    let input = json!({"method":parts.method.as_str(),"path":path,"query":query,
        "range":parts.headers.get(header::RANGE).and_then(|v|v.to_str().ok())});
    let result = tokio::task::spawn_blocking({ let route = route.clone(); move || resolve(&route,input) }).await;
    match result {
        Ok(Ok(media)) => source::respond(route, media, &parts.method, &parts.headers).await,
        Ok(Err(status)) => status.into_response(),
        Err(_) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}
fn checked_path(value: &Value) -> Option<PathBuf> {
    let path = PathBuf::from(value["path"].as_str()?);
    (path.is_absolute() && content_type(&path).is_some()).then_some(path)
}
fn resolve(route: &Route, input: Value) -> Result<Media, StatusCode> {
    use StatusCode as Status;
    if !route.alive() { return Err(Status::SERVICE_UNAVAILABLE); }
    let output = route.registered.call("openMedia", input, Duration::from_secs(10)).map_err(|_| Status::BAD_GATEWAY)?;
    if output.is_null() { return Err(Status::NOT_FOUND); }
    let selection: Selection = serde_json::from_value(output).map_err(|_| Status::BAD_GATEWAY)?;
    match selection {
        Selection::Prepared { key } => {
            let mut cache = route.registered.prepared.lock().map_err(|_| Status::SERVICE_UNAVAILABLE)?;
            let (path, expires) = cache.get_mut(&key).filter(|(_, expires)| *expires > Instant::now()).ok_or(Status::NOT_FOUND)?;
            *expires = Instant::now() + Duration::from_secs(4 * 60 * 60);
            source::select_audio(source::Audio::File(path.clone()), None, None)
        }
        Selection::Transcoded { key } => {
            if key.len()!=32 || !key.bytes().all(|b|b.is_ascii_hexdigit()){return Err(Status::BAD_REQUEST);}
            let reply=(route.registered.host)("media.transcodePlan".into(),json!({"key":key}));
            if reply["ok"]!=true{return Err(Status::FORBIDDEN);}
            let plan=&reply["data"];
            let options:transcode::Options=serde_json::from_value(plan["options"].clone()).map_err(|_|Status::BAD_GATEWAY)?;
            if let Some(path)=checked_path(plan) {
                let seek_key=(plan["preflight"]==true).then_some(key);
                source::select_audio(source::Audio::File(path),Some(options),seek_key)
            }else if let Some(url)=plan["url"].as_str(){
                source::select_audio(source::Audio::Remote(source::network_url(url,route.port())?),Some(options),None)
            }else{Err(Status::BAD_GATEWAY)}
        }
        other => source::resolve_nonlocal(route, other)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_listener_rejects_lan_control_before_dispatch() {
        let lan = "192.168.2.114".parse().unwrap();
        let local = "127.0.0.1".parse().unwrap();
        for path in ["/api/config", "/api/accounts", "/events", "/watch/start"] {
            assert_eq!(route_for(local, path), Ok(HttpRoute::Control));
            assert_eq!(route_for(lan, path), Err(StatusCode::FORBIDDEN));
        }
        let path = "/api/v1/streams/0123456789abcdef0123456789abcdef";
        assert_eq!(route_for(local, path), Ok(HttpRoute::Media));
        assert_eq!(route_for(lan, path), Ok(HttpRoute::Media));
        assert_eq!(route_for(lan, "/"), Ok(HttpRoute::Unknown));
    }
    #[test]
    fn media_requires_token_and_only_opaque_capabilities_from_lan() {
        let lan = "192.168.2.5".parse().unwrap();
        let loopback = "127.0.0.1".parse().unwrap();
        let path = "/api/v1/streams/0123456789abcdef0123456789abcdef";
        assert!(!authorized_media(lan,path,"","secret"));
        assert!(!authorized_media(lan,path,"access_token=wrong","secret"));
        assert!(!authorized_media(lan,"/api/v1/songs/1/play","access_token=secret","secret"));
        assert!(authorized_media(lan,path,"access_token=secret","secret"));
        assert!(authorized_media(loopback,"/api/v1/songs/1/play","access_token=secret","secret"));
        assert!(!authorized_media("8.8.8.8".parse().unwrap(),path,"access_token=secret","secret"));
    }
}
fn content_type(path: &Path) -> Option<&'static str> {
    Some(match path.extension().and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase).as_deref()
    {
        Some("mp3") => "audio/mpeg",
        Some("flac") => "audio/flac",
        Some("wav") => "audio/wav",
        Some("m4a" | "mp4") => "audio/mp4",
        Some("aac") => "audio/aac",
        Some("ogg" | "opus") => "audio/ogg",
        Some("aiff" | "aif" | "aifc") => "audio/aiff",
        Some("wma") => "audio/x-ms-wma",
        _ => return None,
    })
}

async fn stream(
    route: Route, path: &Path, method: &Method, headers: &HeaderMap,
    temp: Option<Arc<transcode::TempAudio>>,
) -> Response {
    use StatusCode as Status;
    if !route.alive() {
        return Status::SERVICE_UNAVAILABLE.into_response();
    }
    let Some(content_type) = content_type(path) else { return Status::NOT_FOUND.into_response() };
    let Ok(mut file) = tokio::fs::File::open(path).await else { return Status::NOT_FOUND.into_response() };
    let Ok(metadata) = file.metadata().await else { return Status::NOT_FOUND.into_response() };
    if !metadata.is_file() {
        return Status::NOT_FOUND.into_response();
    }
    let size = metadata.len();
    let mut reply = Response::builder()
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-store")
        .header("x-content-type-options", "nosniff");
    let length = if let Some(value) = headers.get(header::RANGE) {
        let Some((start, end)) = value.to_str().ok().and_then(|value| byte_range(value, size)) else {
            return (Status::RANGE_NOT_SATISFIABLE, [(header::CONTENT_RANGE, format!("bytes */{size}"))])
                .into_response();
        };
        if file.seek(SeekFrom::Start(start)).await.is_err() {
            return Status::SERVICE_UNAVAILABLE.into_response();
        }
        reply = reply.status(Status::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}"));
        end - start + 1
    } else {
        size
    };
    let reader = file.take(length);
    let body = if method == Method::HEAD {
        Body::empty()
    } else {
        Body::from_stream(futures_util::stream::try_unfold((route, reader, temp), |(route, mut reader, temp)| async move {
            if !route.alive() {
                return Err(std::io::Error::other("Media route revoked"));
            }
            let mut data = vec![0; 64 * 1024];
            let read = reader.read(&mut data).await?;
            if read == 0 {
                return Ok(None);
            }
            data.truncate(read);
            Ok(Some((Bytes::from(data), (route, reader, temp))))
        }))
    };
    reply.header(header::CONTENT_LENGTH, length).body(body)
        .unwrap_or_else(|_| Status::INTERNAL_SERVER_ERROR.into_response())
}

fn byte_range(value: &str, size: u64) -> Option<(u64, u64)> {
    let last = size.checked_sub(1)?;
    let (start, end) = value.strip_prefix("bytes=")?.split_once('-')?;
    if start.is_empty() {
        let suffix = end.parse::<u64>().ok().filter(|value| *value != 0)?;
        return Some((size.saturating_sub(suffix), last));
    }
    let start = start.parse::<u64>().ok()?;
    let end = if end.is_empty() { last } else { end.parse::<u64>().ok()?.min(last) };
    (start <= end).then_some((start, end))
}
