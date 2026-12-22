//! A separate loopback origin per lyrics wallpaper, never a desktop capture.
//! The bearer path, owner lease and scoped reads keep it out of the host UI's trust boundary.
use super::{index_project, web_preview, web_preferences::{SavedWallpaper, Snapshot, MAX_BYTES}, WallpaperEngineState};
use crate::plugin_host::remote::access::Access;
use axum::{body::Body, extract::{Request, State}, response::Response, Router};
use std::{net::{Ipv4Addr, TcpListener}, path::{Path, PathBuf}, sync::{Arc, atomic::{AtomicBool, Ordering}}, time::Duration};
use tauri::{http::{header, StatusCode}, Manager};
use tokio::{sync::{oneshot, Semaphore}, time::sleep};

#[derive(Default)]
pub(super) struct EmbeddedSlot(pub(super) std::sync::Mutex<Option<Session>>);

pub(super) struct Session {
    id: String,
    owner: String,
    access: Access,
    stop: Option<oneshot::Sender<()>>,
    closed: Arc<AtomicBool>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.closed.store(true, Ordering::Release);
        if let Some(stop) = self.stop.take() { let _ = stop.send(()); }
    }
}

#[derive(Clone)]
struct Site {
    id: String,
    authority: String,
    root: PathBuf,
    entry: PathBuf,
    preferences: Option<Arc<SavedWallpaper>>,
    alive: Arc<dyn Fn() -> bool + Send + Sync>,
    reads: Arc<Semaphore>,
}

pub(in crate::plugin_host::wallpaper_remote) fn start(
    app: &tauri::AppHandle, project_id: &str, manual_root: Option<String>, access: &Access,
) -> Result<serde_json::Value, String> {
    if app.get_webview_window("main").is_none() { return Err("Web wallpaper requires Mono for Windows".into()); }
    access.check().map_err(|e| e.message)?;
    let state = app.state::<WallpaperEngineState>();
    let path = || state.projects.lock().ok()?.get(project_id)?.project_file.parent().map(Path::to_path_buf);
    let root = match path() {
        Some(root) => root,
        None => {
            super::wallpaper_engine_list_projects(app.state(), manual_root)?;
            path().ok_or("Wallpaper not found; rescan the library")?
        }
    };
    let (project, record) = index_project(&root, "").ok_or("Wallpaper folder unavailable")?;
    if project.id != project_id { return Err("Wallpaper folder changed; rescan the library".into()); }
    let entry = record.web_entry.ok_or("The selected wallpaper has no local Web entry")?;
    let relative = entry.strip_prefix(&root).map_err(|_| "Invalid Web entry")?;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|e|e.to_string())?;
    listener.set_nonblocking(true).map_err(|e|e.to_string())?;
    let authority = listener.local_addr().map_err(|e|e.to_string())?.to_string();
    let id = uuid::Uuid::new_v4().simple().to_string();
    let mut url = tauri::Url::parse(&format!("http://{authority}/{id}/")).map_err(|e|e.to_string())?;
    {
        let mut segments = url.path_segments_mut().map_err(|_| "Invalid Web preview URL")?;
        segments.pop_if_empty();
        for component in relative.components() {
            segments.push(component.as_os_str().to_str().ok_or("Invalid wallpaper entry name")?);
        }
    }
    let mut slot = state.embedded_web.0.lock().map_err(|_| "Preview unavailable")?;
    if slot.as_ref().is_some_and(|s| s.owner != access.consumer_binding.instance_id && s.access.check().is_ok()) {
        return Err("Another lyrics view already owns the Web wallpaper".into());
    }
    access.check().map_err(|e|e.message)?;
    let closed = Arc::new(AtomicBool::new(false));
    let check_closed = closed.clone();
    let check_access = access.clone();
    let alive: Arc<dyn Fn() -> bool + Send + Sync> = Arc::new(move ||
        !check_closed.load(Ordering::Acquire) && check_access.check().is_ok());
    let preferences = crate::paths::data(app.path()).ok().and_then(|data| SavedWallpaper::load(&data, project_id)).map(Arc::new);
    let site = Site { id: id.clone(), authority, root, entry, preferences, alive: alive.clone(), reads: Arc::new(Semaphore::new(6)) };
    let (stop, rx) = oneshot::channel();
    let listener = {
        let _enter = tauri::async_runtime::handle().inner().enter();
        tokio::net::TcpListener::from_std(listener).map_err(|e|e.to_string())?
    };
    *slot = Some(Session { id: id.clone(), owner: access.consumer_binding.instance_id.clone(),
        access: access.clone(), stop: Some(stop), closed });
    tauri::async_runtime::spawn(async move {
        let router = Router::new().fallback(read).with_state(site);
        let _ = axum::serve(listener, router).with_graceful_shutdown(async move {
            tokio::select! {
                _ = rx => {},
                _ = async { while alive() { sleep(Duration::from_secs(1)).await; } } => {},
            }
        }).await;
    });
    Ok(serde_json::json!({"sessionId":id, "url": url.as_str()}))
}

pub(in crate::plugin_host::wallpaper_remote) fn stop(
    app: &tauri::AppHandle, id: &str, access: &Access,
) -> Result<(), String> {
    let state = app.state::<WallpaperEngineState>();
    let owns = |s: &Session| s.id == id && s.owner == access.consumer_binding.instance_id;
    if !state.embedded_web.0.lock().map_err(|_| "Preview unavailable")?.as_ref().is_some_and(owns) { return Ok(()); }
    // The frame has just been removed. Give its keepalive/pagehide write a short
    // chance to finish before revoking the session and starting another one.
    std::thread::sleep(Duration::from_millis(240));
    let mut slot = state.embedded_web.0.lock().map_err(|_| "Preview unavailable")?;
    if slot.as_ref().is_some_and(owns) { *slot = None; }
    Ok(())
}

fn project_path(site: &Site, path: &str) -> Option<PathBuf> {
    let (token, path) = path.strip_prefix('/')?.split_once('/')?;
    if token != site.id { return None; }
    if path.is_empty() { return Some(site.entry.clone()); }
    Some(site.root.join(web_preview::relative_path(&format!("/{path}"))?))
}

async fn read(State(site): State<Site>, request: Request) -> Response {
    let fail = |status| {
        let mut response = Response::new(Body::empty());
        *response.status_mut() = status;
        response.headers_mut().insert(header::CONTENT_SECURITY_POLICY,
            header::HeaderValue::from_static("sandbox; default-src 'none'"));
        response
    };
    if !(site.alive)() || request.headers().get(header::HOST).and_then(|h|h.to_str().ok()) != Some(&site.authority) {
        return fail(StatusCode::NOT_FOUND);
    }
    if request.uri().path() == format!("/{}/.mono-wallpaper-state",site.id) {
        let result = persist(&site, request).await;
        return fail(result.err().unwrap_or(StatusCode::NO_CONTENT));
    }
    let Some(path) = project_path(&site, request.uri().path()) else { return fail(StatusCode::NOT_FOUND); };
    let Ok(permit) = site.reads.clone().acquire_owned().await else { return fail(StatusCode::SERVICE_UNAVAILABLE); };
    let (parts, _) = request.into_parts();
    let request = tauri::http::Request::from_parts(parts, Vec::new());
    let alive = site.alive.clone();
    let job = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        if !(site.alive)() { return Err(StatusCode::NOT_FOUND); }
        let is_html = web_preview::mime(&path).is_some_and(|mime| mime.starts_with("text/html"));
        let mut response = web_preview::serve(&site.root, &path, &request)?;
        if is_html && request.method() == tauri::http::Method::GET && response.status() == StatusCode::OK {
            let mut body = std::mem::take(response.body_mut());
            let at = body.iter().take(4096).copied().collect::<Vec<_>>().windows(5)
                .position(|w| w.eq_ignore_ascii_case(b"<head"))
                .and_then(|head| body[head..].iter().position(|c| *c == b'>').map(|end|head+end+1))
                .unwrap_or(0);
            let script = format!(r#"<script>
(()=>{{
 let failed=false;
 addEventListener('error',e=>{{if(e.target?.tagName==='SCRIPT') failed=true;}},true);
 addEventListener('play',e=>{{if(e.target instanceof HTMLMediaElement) e.target.muted=true;}},true);
 addEventListener('load',()=>{{
   window.top.postMessage({{type:failed?'mono-wallpaper-failed':'mono-wallpaper-ready',sessionId:'{}'}},'*');
 }},{{once:true}});
}})();
</script>"#, site.id);
            let script = if let Some(storage) = &site.preferences {
                format!("<script>({})('{}',{});</script>{script}",
                    include_str!("web_storage_bridge.js"), site.id, storage.script_state())
            } else { script };
            body.splice(at..at,script.into_bytes());
            response.headers_mut().insert(header::CONTENT_LENGTH, header::HeaderValue::from_str(&body.len().to_string()).unwrap());
            *response.body_mut() = body;
        }
        Ok(response.map(Body::from))
    }).await;
    if !alive() { return fail(StatusCode::NOT_FOUND); }
    match job { Ok(Ok(result)) => result, Ok(Err(status)) => fail(status), Err(_) => fail(StatusCode::INTERNAL_SERVER_ERROR) }
}

async fn persist(site: &Site, request: Request) -> Result<(), StatusCode> {
    let Some(storage) = site.preferences.clone() else { return Err(StatusCode::NOT_FOUND); };
    if request.method() != tauri::http::Method::POST { return Err(StatusCode::METHOD_NOT_ALLOWED); }
    let origin = format!("http://{}", site.authority);
    if request.headers().get(header::ORIGIN).and_then(|value| value.to_str().ok()) != Some(origin.as_str()) {
        return Err(StatusCode::FORBIDDEN);
    }
    if request.headers().get(header::CONTENT_TYPE).and_then(|value| value.to_str().ok()) != Some("application/json") {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let Ok(permit) = site.reads.clone().try_acquire_owned() else { return Err(StatusCode::TOO_MANY_REQUESTS); };
    let body = tokio::time::timeout(Duration::from_secs(2), axum::body::to_bytes(request.into_body(), MAX_BYTES))
        .await.map_err(|_| StatusCode::REQUEST_TIMEOUT)?.map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
    let data: Snapshot = serde_json::from_slice(&body).map_err(|_| StatusCode::BAD_REQUEST)?;
    let live = site.alive.clone();
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        storage.save(data, ||live())
    }).await.map_err(|_|StatusCode::INTERNAL_SERVER_ERROR)?
}
