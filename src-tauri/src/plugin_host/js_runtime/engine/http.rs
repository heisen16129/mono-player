use reqwest::{
    header::{HeaderMap, HeaderName, HeaderValue, CONTENT_LENGTH, CONTENT_TYPE, LOCATION, SET_COOKIE},
    redirect::Policy,
    Client, Method, Url,
};
use rquickjs::{function::{Async, Func}, AsyncContext, Error, Function};
use serde::Deserialize;
use serde_json::json;
use std::{collections::BTreeMap, sync::Arc, time::{Duration, Instant}};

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

/// Installs `httpRequest(url, optionsJson?)` with host authorization and bounded I/O.
/// Options support method, headers, a UTF-8 body, and binary response mode.
pub async fn install_http(
    context: &AsyncContext,
    authorize: impl Fn(&Url) -> bool + 'static,
) -> Result<(), String> {
    let client = Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|error| error.to_string())?;
    let authorize = Arc::new(authorize);
    context
        .with(|ctx| {
            let request = Function::new(
                ctx.clone(),
                Async(move |url: String, options_json: rquickjs::function::Opt<String>| {
                    let client = client.clone();
                    let authorize = authorize.clone();
                    async move {
                        let url = Url::parse(&url).map_err(|_| http_error("Invalid HTTP URL"))?;
                        if !matches!(url.scheme(), "http" | "https")
                            || !url.username().is_empty()
                            || url.password().is_some()
                            || !authorize(&url)
                        {
                            return Err(http_error("HTTP URL is not authorized"));
                        }
                        let raw = options_json.0.unwrap_or_else(|| "{}".into());
                        if raw.len() > MAX_REQUEST_BODY_BYTES + MAX_REQUEST_HEADERS_BYTES + 4096 {
                            return Err(http_error("HTTP request options exceed the size limit"));
                        }
                        let options: RequestOptions = serde_json::from_str(&raw)
                            .map_err(|_| http_error("Invalid HTTP request options"))?;
                        request_text(&client, url, options).await.map_err(http_error)
                    }
                }),
            )?;
            let globals = ctx.globals();
            globals.set("httpRequest", request)?;
            globals.set("normalizeHttpUrl", Func::from(normalize_http_url))
        })
        .await
        .map_err(|error| error.to_string())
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

async fn request_text(client: &Client, url: Url, options: RequestOptions) -> Result<String, &'static str> {
    let request_id = uuid::Uuid::new_v4().to_string();
    let started = Instant::now();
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
    eprintln!("[host-js-http] {}", json!({"event":"request","requestId":request_id,"method":options.method,"url":logged_url.as_str()}));
    let result = request_text_inner(client, url, options).await;
    match &result {
        Ok(value) => {
            let response: serde_json::Value = serde_json::from_str(value).expect("encoded HTTP response");
            eprintln!("[host-js-http] {}", json!({"event":"response","requestId":request_id,"elapsedMs":started.elapsed().as_millis(),"status":response["status"],"headers":response["headers"]}));
        }
        Err(error) => eprintln!("[host-js-http] {}", json!({"event":"error","requestId":request_id,"elapsedMs":started.elapsed().as_millis(),"message":error})),
    }
    result
}

async fn request_text_inner(client: &Client, url: Url, options: RequestOptions) -> Result<String, &'static str> {
    let method = request_method(&options.method, options.body.is_some())?;
    let headers = request_headers(options.headers)?;
    if options.body.as_ref().is_some_and(|body| body.len() > MAX_REQUEST_BODY_BYTES) {
        return Err("HTTP request body exceeds the size limit");
    }

    let mut request = client.request(method, url).headers(headers);
    if let Some(ms) = options.timeout_ms {
        request = request.timeout(Duration::from_millis(ms.clamp(1, 120_000)));
    }
    if let Some(body) = options.body {
        request = request.body(body);
    }
    let mut response = request.send().await.map_err(|error| {
        if error.is_timeout() { "HTTP request timed out" }
        else if error.is_connect() { "HTTP connection failed" }
        else { "HTTP request failed" }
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
        if error.is_timeout() { "HTTP response timed out" }
        else { "HTTP response read failed" }
    })? {
        if chunk.len() > MAX_RESPONSE_BODY_BYTES - bytes.len() {
            return Err("HTTP response exceeds the size limit");
        }
        bytes.extend_from_slice(&chunk);
    }

    if options.binary {
        return Ok(json!({ "status": status, "headers": response_headers, "location": location, "setCookies": cookies, "bytes": bytes }).to_string());
    }
    let body = String::from_utf8(bytes).map_err(|_| "HTTP response is not UTF-8")?;
    Ok(json!({ "status": status, "headers": response_headers, "location": location, "setCookies": cookies, "body": body }).to_string())
}

fn http_error(message: &'static str) -> Error {
    Error::new_from_js_message("HTTP request", "response", message)
}
