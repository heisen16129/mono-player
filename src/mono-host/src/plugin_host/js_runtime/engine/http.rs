use reqwest::{
    header::{HeaderMap, HeaderName, HeaderValue, CONTENT_LENGTH, CONTENT_TYPE, LOCATION, SET_COOKIE},
    redirect::Policy,
    Client, Method, Url,
};
use rquickjs::{function::{Async, Func}, AsyncContext, CatchResultExt, Error, Function};
use serde::Deserialize;
use serde_json::json;
use std::{collections::{BTreeMap, HashMap}, sync::{Arc, Mutex, OnceLock}, time::{Duration, Instant}};
use mono_ipc_protocol::{ErrorCode, RemoteError};
use tokio::sync::oneshot;

const DEFAULT_TIMEOUT_MS: u64 = 6000;
const MAX_TIMEOUT_MS: u64 = 120_000;
type Pending = Arc<Mutex<HashMap<String, Option<oneshot::Sender<()>>>>>;
type HttpResult = Result<String, RemoteError>;

fn io_runtime() -> Result<&'static tokio::runtime::Runtime, String> {
    static IO: OnceLock<Result<tokio::runtime::Runtime, String>> = OnceLock::new();
    IO.get_or_init(|| tokio::runtime::Builder::new_multi_thread().worker_threads(2)
        .thread_name("mono-host-http").enable_all().build().map_err(|error| error.to_string()))
        .as_ref().map_err(Clone::clone)
}
fn error(code: ErrorCode, message: impl Into<String>) -> RemoteError { RemoteError::new(code, message) }
fn timeout_error() -> RemoteError { error(ErrorCode::Timeout, "HTTP request timed out") }
fn cancelled_error() -> RemoteError { error(ErrorCode::Cancelled, "HTTP request cancelled") }
fn encode_result(result: HttpResult) -> String {
    match result {
        Ok(value) => json!({"ok":true,"data":value}).to_string(),
        Err(error) => json!({"ok":false,"error":error}).to_string(),
    }
}

const MAX_REQUEST_BODY_BYTES: usize = 1024 * 1024;
const MAX_RESPONSE_BODY_BYTES: usize = 1024 * 1024;
const MAX_REQUEST_HEADERS_BYTES: usize = 8192;

#[derive(Deserialize)]
#[serde(default, deny_unknown_fields)]
struct RequestOptions {
    method: String,
    headers: BTreeMap<String, String>,
    body: Option<String>,
    binary: bool,
    timeout_ms: Option<u64>,
}

impl Default for RequestOptions {
    fn default() -> Self {
        Self { method: "GET".into(), headers: BTreeMap::new(), body: None, binary: false, timeout_ms: None }
    }
}

/// Installs the existing buffered HTTP API. Every request runs independently
/// of QuickJS scheduling; deadlines start when the native binding is called.
pub async fn install_http(
    context: &AsyncContext,
    authorize: impl Fn(&Url) -> bool + Send + Sync + 'static,
) -> Result<(), String> {
    let runtime = io_runtime()?.handle().clone();
    let client = Client::builder().redirect(Policy::none())
        .timeout(Duration::from_millis(MAX_TIMEOUT_MS)).build()
        .map_err(|error| error.to_string())?;
    let authorize = Arc::new(authorize);
    let pending: Pending = Arc::default();
    let cancellation = pending.clone();
    context.with(|ctx| {
        let result = (|| {
        let request = Function::new(ctx.clone(), Async(move |id: String, url: String, raw: String| {
            // Registration and timestamp occur before the returned future is polled.
            let started = Instant::now();
            let registered = (|| {
                if id.is_empty() || id.len() > 128 { return Err(error(ErrorCode::InvalidArgument, "Invalid HTTP request ID")); }
                let url = Url::parse(&url).map_err(|_| error(ErrorCode::InvalidArgument, "Invalid HTTP URL"))?;
                if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty()
                    || url.password().is_some() || !authorize(&url) {
                    return Err(error(ErrorCode::PermissionDenied, "HTTP URL is not authorized"));
                }
                if raw.len() > MAX_REQUEST_BODY_BYTES + MAX_REQUEST_HEADERS_BYTES + 4096 {
                    return Err(error(ErrorCode::InvalidArgument, "HTTP request options exceed the size limit"));
                }
                let options: RequestOptions = serde_json::from_str(&raw)
                    .map_err(|_| error(ErrorCode::InvalidArgument, "Invalid HTTP request options"))?;
                let ms = options.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS);
                if !(1..=MAX_TIMEOUT_MS).contains(&ms) {
                    return Err(error(ErrorCode::InvalidArgument, "HTTP timeout must be between 1 and 120000 ms"));
                }
                let deadline = started + Duration::from_millis(ms);
                let (cancel, cancelled) = oneshot::channel();
                let (mut reply, receiver) = oneshot::channel();
                {
                    let mut active = pending.lock().map_err(|_| error(ErrorCode::Internal, "HTTP request registry unavailable"))?;
                    if active.contains_key(&id) { return Err(error(ErrorCode::Conflict, "Duplicate HTTP request ID")); }
                    active.insert(id.clone(), Some(cancel));
                }
                let active = pending.clone();
                let client = client.clone();
                let authorize = authorize.clone();
                runtime.spawn(async move {
                    let log_id = uuid::Uuid::new_v4().to_string();
                    log_request(&log_id, &url, &options.method);
                    // A VM drop, explicit AbortController, or deadline all drop
                    // the reqwest future/response immediately, not just its JS waiter.
                    let result = tokio::select! {
                        biased;
                        _ = cancelled => Err(cancelled_error()),
                        _ = reply.closed() => Err(cancelled_error()),
                        result = tokio::time::timeout_at(tokio::time::Instant::from_std(deadline), async {
                            if !authorize(&url) { return Err(error(ErrorCode::PermissionDenied, "HTTP URL is not authorized")); }
                            request_text_inner(&client, url, options, deadline).await
                        }) => result.unwrap_or_else(|_| Err(timeout_error())),
                    };
                    if let Ok(mut registry) = active.lock() { registry.remove(&id); }
                    log_response(&log_id, started, &result);
                    let _ = reply.send(result);
                });
                Ok(receiver)
            })();
            async move {
                let result = match registered {
                    Ok(receiver) => receiver.await.unwrap_or_else(|_| Err(cancelled_error())),
                    Err(error) => Err(error),
                };
                Ok::<String, Error>(encode_result(result))
            }
        }))?;
        let globals = ctx.globals();
        globals.set("__monoHttpRequest", request)?;
        globals.set("__monoHttpCancel", Func::from(move |id: String| {
            // Keep the entry until the task actually stops so IDs cannot be reused early.
            if let Ok(mut active) = cancellation.lock() {
                if let Some(sender) = active.get_mut(&id).and_then(Option::take) { let _ = sender.send(()); }
            }
        }))?;
        globals.set("normalizeHttpUrl", Func::from(normalize_http_url))?;
        ctx.eval::<(), _>(r#"
            (() => {
              const beginRequest = globalThis.__monoHttpRequest;
              delete globalThis.__monoHttpRequest;
              globalThis.httpRequest = async (url, options, id = randomUuid()) => {
                const reply = JSON.parse(await beginRequest(id, String(url), options ?? '{}'));
                if (!reply.ok) {
                  const e = new Error(reply.error.message);
                  e.code = reply.error.code;
                  if (e.code === 'TIMEOUT') e.name = 'TimeoutError';
                  if (e.code === 'CANCELLED') e.name = 'AbortError';
                  throw e;
                }
                return reply.data;
              };
            })();
        "#)
        })();
        result.catch(&ctx).map_err(|error| format!("HTTP runtime initialization: {error}"))
    }).await
}

fn normalize_http_url(text: String) -> Option<String> {
    let url = Url::parse(&text).ok()?;
    (matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none())
    .then(|| url.to_string())
}

fn request_method(text: &str, has_body: bool) -> Result<Method, &'static str> {
    let method = match text {
        "GET" => Method::GET,
        "HEAD" => Method::HEAD,
        "POST" => Method::POST,
        "PUT" => Method::PUT,
        "PATCH" => Method::PATCH,
        "DELETE" => Method::DELETE,
        _ => return Err("HTTP request method is not supported"),
    };
    if has_body && matches!(method, Method::GET | Method::HEAD) {
        return Err("GET and HEAD requests cannot have a body");
    }
    Ok(method)
}

fn request_headers(values: BTreeMap<String, String>) -> Result<HeaderMap, &'static str> {
    let mut headers = HeaderMap::new();
    let mut size = 0usize;
    for (name, value) in values {
        size = size.saturating_add(name.len()).saturating_add(value.len());
        if size > MAX_REQUEST_HEADERS_BYTES {
            return Err("HTTP request headers exceed the size limit");
        }
        let name = HeaderName::from_bytes(name.as_bytes()).map_err(|_| "Invalid HTTP request headers")?;
        if headers.contains_key(&name) {
            return Err("Invalid HTTP request headers");
        }
        headers.insert(name, HeaderValue::from_str(&value).map_err(|_| "Invalid HTTP request headers")?);
    }
    Ok(headers)
}

fn log_request(request_id: &str, url: &Url, method: &str) {
    let mut logged_url = url.clone();
    let query: Vec<(String, String)> = logged_url.query_pairs().map(|(key, value)| {
        let name = key.to_ascii_lowercase();
        let sensitive = matches!(name.as_str(), "key" | "apikey" | "api_key" | "api-key") || ["token", "secret", "password", "authorization", "cookie", "signature"].iter().any(|field| name.contains(field));
        (key.into_owned(), if sensitive { "[REDACTED]".into() } else { value.into_owned() })
    }).collect();
    if !query.is_empty() {
        logged_url.query_pairs_mut().clear().extend_pairs(query);
    }
    logged_url.set_fragment(None);
    eprintln!("[host-js-http] {}", json!({"event":"request","requestId":request_id,"method":method,"url":logged_url.as_str()}));
}

fn log_response(request_id: &str, started: Instant, result: &HttpResult) {
    match result {
        Ok(value) => {
            let response: serde_json::Value = serde_json::from_str(value).expect("encoded HTTP response");
            eprintln!("[host-js-http] {}", json!({"event":"response","requestId":request_id,"elapsedMs":started.elapsed().as_millis(),"status":response["status"],"headers":response["headers"]}));
        }
        Err(error) => eprintln!("[host-js-http] {}", json!({"event":"error","requestId":request_id,"elapsedMs":started.elapsed().as_millis(),"code":error.code,"message":error.message})),
    }
}

async fn request_text_inner(client: &Client, url: Url, options: RequestOptions, deadline: Instant) -> HttpResult {
    let method = request_method(&options.method, options.body.is_some()).map_err(|m| error(ErrorCode::InvalidArgument, m))?;
    let headers = request_headers(options.headers).map_err(|m| error(ErrorCode::InvalidArgument, m))?;
    if options.body.as_ref().is_some_and(|body| body.len() > MAX_REQUEST_BODY_BYTES) {
        return Err(error(ErrorCode::InvalidArgument, "HTTP request body exceeds the size limit"));
    }

    let remaining = deadline.saturating_duration_since(Instant::now());
    if remaining.is_zero() { return Err(timeout_error()); }
    let mut request = client.request(method, url).headers(headers).timeout(remaining);
    if let Some(body) = options.body {
        request = request.body(body);
    }
    let mut response = request.send().await.map_err(|error| {
        if error.is_timeout() { timeout_error() }
        else if error.is_connect() { RemoteError::new(ErrorCode::ServiceUnavailable, "HTTP connection failed") }
        else { RemoteError::new(ErrorCode::ServiceUnavailable, "HTTP request failed") }
    })?;

    let status = response.status().as_u16();
    let location = response.headers().get(LOCATION).and_then(|value| value.to_str().ok());
    let cookies = response.headers().get_all(SET_COOKIE).iter()
        .filter_map(|value| value.to_str().ok()).collect::<Vec<_>>();
    let response_headers = json!({
        "content-type": response.headers().get(CONTENT_TYPE).and_then(|value| value.to_str().ok()),
        "content-length": response.headers().get(CONTENT_LENGTH).and_then(|value| value.to_str().ok()),
    });
    // Login redirects and cookies are returned to the script separately from
    // diagnostic headers. Each follow-up request goes through authorization.
    let location = location.map(str::to_owned);
    let cookies: Vec<String> = cookies.into_iter().map(str::to_owned).collect();
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|error| {
        if error.is_timeout() { timeout_error() }
        else { RemoteError::new(ErrorCode::ServiceUnavailable, "HTTP response read failed") }
    })? {
        if chunk.len() > MAX_RESPONSE_BODY_BYTES - bytes.len() {
            return Err(error(ErrorCode::InvalidArgument, "HTTP response exceeds the size limit"));
        }
        bytes.extend_from_slice(&chunk);
    }

    if options.binary {
        return Ok(json!({ "status": status, "headers": response_headers, "location": location, "setCookies": cookies, "bytes": bytes }).to_string());
    }
    let body = String::from_utf8(bytes).map_err(|_| error(ErrorCode::InvalidArgument, "HTTP response is not UTF-8"))?;
    Ok(json!({ "status": status, "headers": response_headers, "location": location, "setCookies": cookies, "body": body }).to_string())
}

