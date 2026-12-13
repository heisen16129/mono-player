//! Window-scoped, local-only preview of an indexed Wallpaper Engine Web project.
//! The separate webview label is not in Mono's Tauri capabilities.
use super::{index_project, WallpaperEngineState};
use crate::plugin_host::storage_files::{resource_range, TaskFiles};
use percent_encoding::percent_decode_str;
use std::{io::{Read, Seek, SeekFrom}, path::{Path, PathBuf}};
use tauri::{http::{header, Method, Request, Response, StatusCode}, Manager, WebviewUrl, WebviewWindowBuilder};

const ORIGIN: &str = "http://wallpaper-web.localhost";
const HOST: &str = "wallpaper-web.localhost";
const MAX_FULL_BYTES: u64 = 64 * 1024 * 1024;
const MAX_RANGE_BYTES: u64 = 4 * 1024 * 1024;
const CSP: &str = "sandbox allow-scripts allow-same-origin; default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

pub(super) struct Preview {
    project_id: String,
    root: PathBuf,
    entry: PathBuf,
}

pub(in crate::plugin_host::wallpaper_remote) fn open(app: &tauri::AppHandle, project_id: &str) -> Result<(), String> {
    let state = app.state::<WallpaperEngineState>();
    let root = state.projects.lock().map_err(|_| "Wallpaper library unavailable")?
        .get(project_id).and_then(|record| record.project_file.parent()).map(Path::to_path_buf)
        .ok_or("Wallpaper or project folder unavailable; rescan the library")?;
    let (project, record) = index_project(&root, "").ok_or("Wallpaper or project folder unavailable")?;
    if project.id != project_id { return Err("Wallpaper folder changed; rescan the library".into()); }
    let entry = record.web_entry.ok_or("This Web wallpaper does not have a local HTML entry")?;
    let relative = entry.strip_prefix(&root).map_err(|_| "Invalid wallpaper entry")?;
    let mut url = tauri::Url::parse(ORIGIN).map_err(|_| "Preview unavailable")?;
    {
        let mut segments = url.path_segments_mut().map_err(|_| "Preview unavailable")?;
        segments.pop_if_empty();
        for component in relative.components() {
            segments.push(component.as_os_str().to_str().ok_or("Invalid wallpaper entry name")?);
        }
    }
    let main = app.get_webview_window("main").ok_or("Interactive preview requires Mono for Windows")?;
    let label = format!("wallpaper-web-preview-{}", uuid::Uuid::new_v4().simple());
    {
        let mut previews = state.web_previews.lock().map_err(|_| "Preview unavailable")?;
        if let Some((label, _)) = previews.iter().find(|(_, preview)| preview.project_id == project_id) {
            let existing = label.clone();
            drop(previews);
            return match app.get_webview_window(&existing) {
                Some(window) => window.set_focus().map_err(|_| "Cannot focus wallpaper preview".into()),
                None => Ok(()), // A concurrent open is creating this preview.
            };
        }
        if previews.len() >= 4 { return Err("Close a wallpaper preview before opening another".into()); }
        previews.insert(label.clone(), Preview { project_id: project_id.into(), root, entry });
    }
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(url))
        .title(format!("{} 路 Wallpaper Engine", project.title))
        .inner_size(1100.0, 700.0)
        .min_inner_size(640.0, 400.0)
        .center().incognito(true).devtools(false).disable_drag_drop_handler()
        .on_navigation(|url| url.scheme() == "http" && url.host_str() == Some(HOST)
            && url.port().is_none() && url.username().is_empty() && url.password().is_none())
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .parent(&main);
    match builder.and_then(|builder| builder.build()) {
        Ok(window) => {
            let app = app.clone();
            window.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed) { retire(&app, &label); }
            });
            Ok(())
        }
        Err(error) => {
            retire(app, &label);
            Err(format!("Cannot open wallpaper preview: {error}"))
        }
    }
}

fn retire(app: &tauri::AppHandle, label: &str) {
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

pub(crate) fn response(app: &tauri::AppHandle, label: &str, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wallpaper_web_preview_blocks_non_project_paths() {
        assert_eq!(relative_path("/assets/%E8%A1%A3%E6%A9%B1.webp"), Some(PathBuf::from("assets").join("\u{8863}\u{6a71}.webp")));
        for path in ["/../config.json", "/%2e%2e/config.json", "/%2fsecret", "/a%5csecret", "/C%3A/secret", "/file.js%00", "/a./x", "//x"] {
            assert!(relative_path(path).is_none(), "{path}");
        }
        assert!(mime(Path::new("plugin.exe")).is_none());
    }

    #[test]
    fn wallpaper_web_preview_serves_safe_ranges_and_csp() {
        let root = std::env::temp_dir().join(format!("mono-web-preview-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let path = root.join("clip.mp4");
        std::fs::write(&path, b"0123456789").unwrap();
        let request = Request::builder().header(header::RANGE, "bytes=2-5").body(Vec::new()).unwrap();
        let response = serve(&root, &path, &request).unwrap();
        assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(response.headers()[header::CONTENT_RANGE], "bytes 2-5/10");
        assert_eq!(response.body(), b"2345");
        assert!(response.headers()[header::CONTENT_SECURITY_POLICY].to_str().unwrap().contains("connect-src 'self'"));
        let head = Request::builder().method(Method::HEAD).body(Vec::new()).unwrap();
        assert!(serve(&root, &path, &head).unwrap().body().is_empty());
        let post = Request::builder().method(Method::POST).body(Vec::new()).unwrap();
        assert_eq!(serve(&root, &path, &post).unwrap_err(), StatusCode::METHOD_NOT_ALLOWED);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
