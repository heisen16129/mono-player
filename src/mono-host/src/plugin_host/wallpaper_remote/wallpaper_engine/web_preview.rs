//! Window-scoped, local-only preview of an indexed Wallpaper Engine Web project.
//! The separate webview label is not in Mono's Tauri capabilities.
use super::{index_project, WallpaperEngineState};
use crate::plugin_host::storage_files::{resource_range, TaskFiles};
use crate::models::plugin_host::{ErrorCode,HostError,Result as HostResult};
use percent_encoding::percent_decode_str;
use std::{io::{Read, Seek, SeekFrom}, path::{Path, PathBuf}};
use http::{header, Method, Request, Response, StatusCode};

const ORIGIN: &str = "http://wallpaper-web.localhost";
const MAX_FULL_BYTES: u64 = 64 * 1024 * 1024;
const MAX_RANGE_BYTES: u64 = 4 * 1024 * 1024;
const CSP: &str = "sandbox allow-scripts allow-same-origin; default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

pub(super) struct Preview {
    project_id: String,
    root: PathBuf,
    entry: PathBuf,
}

pub(in crate::plugin_host::wallpaper_remote) fn open(app: &crate::context::HostContext, project_id: &str) -> HostResult<()> {
    let unavailable=|message:&str|HostError::new(ErrorCode::ServiceUnavailable,message);
    let missing=|message:&str|HostError::new(ErrorCode::NotFound,message);
    let state = app.state::<WallpaperEngineState>();
    let root = state.projects.lock().map_err(|_| unavailable("Wallpaper library unavailable"))?
        .get(project_id).and_then(|record| record.project_file.parent()).map(Path::to_path_buf)
        .ok_or_else(||missing("Wallpaper or project folder unavailable; rescan the library"))?;
    let (project, record) = index_project(&root, "").ok_or_else(||missing("Wallpaper or project folder unavailable"))?;
    if project.id != project_id { return Err(missing("Wallpaper folder changed; rescan the library")); }
    let entry = record.web_entry.ok_or_else(||missing("This Web wallpaper does not have a local HTML entry"))?;
    let relative = entry.strip_prefix(&root).map_err(|_|HostError::invalid("Invalid wallpaper entry"))?;
    let mut url = url::Url::parse(ORIGIN).map_err(|_|unavailable("Preview unavailable"))?;
    {
        let mut segments = url.path_segments_mut().map_err(|_|unavailable("Preview unavailable"))?;
        segments.pop_if_empty();
        for component in relative.components() {
            segments.push(component.as_os_str().to_str().ok_or_else(||HostError::invalid("Invalid wallpaper entry name"))?);
        }
    }
    if !app.has_platform(){return Err(unavailable("Interactive preview requires a desktop connection"));}
    let label = format!("wallpaper-web-preview-{}", uuid::Uuid::new_v4().simple());
    {
        let mut previews = state.web_previews.lock().map_err(|_|unavailable("Preview unavailable"))?;
        if let Some((label, _)) = previews.iter().find(|(_, preview)| preview.project_id == project_id) {
            let existing = label.clone();
            drop(previews);
            return app.platform_call("wallpaperPreview.focus",serde_json::json!({"label":existing})).map(|_|());
        }
        if previews.len() >= 4 { return Err(HostError::new(ErrorCode::Conflict,"Close a wallpaper preview before opening another")); }
        previews.insert(label.clone(), Preview { project_id: project_id.into(), root, entry });
    }
    let result=app.platform_call("wallpaperPreview.open",serde_json::json!({"label":label,"url":url.as_str(),"title":format!("{} · Wallpaper Engine",project.title)}));
    if result.is_err(){retire(app,&label);}
    result.map(|_|())
}


pub(crate) fn retire(app: &crate::context::HostContext, label: &str) {
    if let Some(state) = app.try_state::<WallpaperEngineState>() {
        if let Ok(mut previews) = state.web_previews.lock() { previews.remove(label); }
    }
}

pub(super) fn relative_path(path: &str) -> Option<PathBuf> {
    let path = path.strip_prefix('/')?;
    let mut relative = PathBuf::new();
    for segment in path.split('/') {
        let value = percent_decode_str(segment).decode_utf8().ok()?;
        if value.is_empty() || value == "." || value == ".."
            || value.ends_with('.') || value.ends_with(' ')
            || value.chars().any(|c| c.is_control() || "/\\:".contains(c))
        { return None; }
        relative.push(value.as_ref());
    }
    Some(relative)
}

pub(super) fn mime(path: &Path) -> Option<&'static str> {
    Some(match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "wasm" => "application/wasm",
        "png" => "image/png", "jpeg" | "jpg" => "image/jpeg",
        "webp" => "image/webp", "gif" => "image/gif", "avif" => "image/avif",
        "svg" => "image/svg+xml", "ico" => "image/x-icon", "bmp" => "image/bmp",
        "webm" => "video/webm", "mp4" | "m4v" => "video/mp4", "ogv" => "video/ogg",
        "mp3" => "audio/mpeg", "ogg" | "opus" => "audio/ogg",
        "wav" => "audio/wav", "m4a" | "aac" => "audio/mp4",
        "woff" => "font/woff", "woff2" => "font/woff2", "ttf" => "font/ttf", "otf" => "font/otf",
        "txt" => "text/plain; charset=utf-8",
        "bin" | "data" | "atlas" | "skel" => "application/octet-stream",
        _ => return None,
    })
}

pub(super) fn serve(root: &Path, path: &Path, request: &Request<Vec<u8>>) -> Result<Response<Vec<u8>>, StatusCode> {
    if !matches!(*request.method(), Method::GET | Method::HEAD) { return Err(StatusCode::METHOD_NOT_ALLOWED); }
    let not_found = |_| StatusCode::NOT_FOUND;
    let content_type = mime(path).ok_or(StatusCode::NOT_FOUND)?;
    let files = TaskFiles::read_scope(root.to_path_buf()).map_err(not_found)?;
    let size = files.metadata(path).map_err(not_found)?.len();
    let range = request.headers().get(header::RANGE);
    let (start, count, partial) = match range {
        Some(value) => {
            let value = value.to_str().map_err(|_| StatusCode::RANGE_NOT_SATISFIABLE)?;
            let (start, end) = resource_range(Some(value), size).ok_or(StatusCode::RANGE_NOT_SATISFIABLE)?;
            (start, (end - start + 1).min(MAX_RANGE_BYTES), true)
        }
        None if size <= MAX_FULL_BYTES || request.method() == Method::HEAD => (0, size, false),
        None => return Err(StatusCode::PAYLOAD_TOO_LARGE),
    };
    let mut body = Vec::new();
    if request.method() == Method::GET {
        let mut file = files.open(path).map_err(not_found)?;
        file.seek(SeekFrom::Start(start)).map_err(not_found)?;
        file.take(count).read_to_end(&mut body).map_err(not_found)?;
        if body.len() as u64 != count { return Err(StatusCode::NOT_FOUND); }
    }
    let mut response = Response::builder()
        .status(if partial { StatusCode::PARTIAL_CONTENT } else { StatusCode::OK })
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, count.to_string())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_SECURITY_POLICY, CSP)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::CACHE_CONTROL, "no-store")
        .header("Cross-Origin-Resource-Policy", "same-origin")
        .header("Referrer-Policy", "no-referrer");
    if partial { response = response.header(header::CONTENT_RANGE, format!("bytes {start}-{}/{size}", start + count - 1)); }
    response.body(body).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

pub(crate) fn response(app: &crate::context::HostContext, label: &str, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let result = (|| {
        let state = app.try_state::<WallpaperEngineState>().ok_or(StatusCode::NOT_FOUND)?;
        let (root, entry) = state.web_previews.lock().ok()
            .and_then(|previews| previews.get(label).map(|preview| (preview.root.clone(), preview.entry.clone())))
            .ok_or(StatusCode::NOT_FOUND)?;
        let path = if request.uri().path() == "/" { entry }
            else { root.join(relative_path(request.uri().path()).ok_or(StatusCode::NOT_FOUND)?) };
        serve(&root, &path, &request)
    })();
    result.unwrap_or_else(|status| Response::builder().status(status)
        .header(header::CONTENT_SECURITY_POLICY, "sandbox; default-src 'none'")
        .header(header::CACHE_CONTROL, "no-store").body(Vec::new()).unwrap())
}
