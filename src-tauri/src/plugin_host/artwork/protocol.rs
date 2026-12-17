//! Browser image requests use the host-managed file service, not Tauri's asset IO.
use std::{io::Read, path::{Path, PathBuf}};
use tauri::{http::{Request, Response, Method}, Manager};

pub(crate) fn track_original_url(id: i64) -> String {
    #[cfg(any(target_os = "windows", target_os = "android"))]
    let prefix = "http://mono-image.localhost";
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    let prefix = "mono-image://localhost";
    format!("{prefix}/track-original/{id}")
}

fn track_original_id(path: &str) -> Option<i64> {
    path.strip_prefix("/track-original/")?.parse::<i64>().ok().filter(|id| *id > 0)
}

pub(super) fn track_original_reference(source: &str) -> Option<i64> {
    let url = tauri::Url::parse(source).ok()?;
    let local = matches!((url.scheme(), url.host_str()),
        ("mono-image", Some("localhost")) | ("http" | "https", Some("mono-image.localhost")));
    if !local || !url.username().is_empty() || url.password().is_some() || url.port().is_some() || url.fragment().is_some() {
        return None;
    }
    track_original_id(url.path())
}

fn path(root: &Path, uri: &str) -> Option<PathBuf> {
    let url = tauri::Url::parse(uri).ok()?;
    crate::plugin_host::artwork::covers::display::parts(uri)?;
    let raw = url.path().strip_prefix('/')?;
    let decoded = percent_encoding::percent_decode_str(raw).decode_utf8().ok()?;
    let mut parts = decoded.split('/');
    let area = parts.next()?;
    let name = parts.next()?;
    if parts.next().is_some() || name.contains(['\\', ':', '\0']) { return None; }
    let (checked_area, checked_name) = crate::plugin_host::artwork::covers::display::parts(&format!("/{area}/{name}"))?;
    Some(root.join(checked_area).join(checked_name))
}

fn read(files: &super::super::file_operations::ManagedDirectory, target: &Path) -> Result<(&'static str, Vec<u8>), u16> {
    let _lease = crate::plugin_host::cache_host_service::files::read_lease(target).map_err(|_|503u16)?;
    let mut file = files.open(target).map_err(|_|404u16)?;
    const LIMIT: u64 = 32 * 1024 * 1024;
    if file.len().map_err(|_|404u16)? > LIMIT { return Err(413); }
    let mut bytes = Vec::new();
    (&mut file).take(LIMIT + 1).read_to_end(&mut bytes).map_err(|_|503u16)?;
    if bytes.len() as u64 > LIMIT { return Err(413); }
    let mime = image_mime(&bytes)?;
    files.check().map_err(|_|503u16)?;
    Ok((mime, bytes))
}

fn image_mime(bytes: &[u8]) -> Result<&'static str, u16> {
    Ok(match image::guess_format(bytes).map_err(|_|415u16)? {
        image::ImageFormat::Png => "image/png", image::ImageFormat::Jpeg => "image/jpeg",
        image::ImageFormat::WebP => "image/webp", image::ImageFormat::Gif => "image/gif",
        image::ImageFormat::Bmp => "image/bmp", _ => return Err(415),
    })
}

pub(crate) fn response_for_carrier(app:&tauri::AppHandle,allowed:bool,request:Request<Vec<u8>>)->Response<Vec<u8>> {
    let result = (|| -> Result<(&'static str, Vec<u8>), u16> {
        if !allowed { return Err(403); }
        if request.method() != Method::GET && request.method() != Method::HEAD { return Err(405); }
        let host = app.try_state::<super::super::commands::HostState>().ok_or(503u16)?;
        let player = app.try_state::<crate::plugin_host::playback_remote::player::PlayerState>().ok_or(503u16)?;
        let cache = player.cache_dir();
        let root = crate::plugin_host::playback_remote::player::mono_cache_dir(&cache);
        let mut uri = request.uri().to_string();
        if let Some(id) = track_original_id(request.uri().path()) {
            use crate::plugin_host::{library_remote::repository::library_domain, requests::Deadline, storage::{domain::Domains, sqlite::Control}};
            {
                let life = host.lifecycle.lock().map_err(|_|503u16)?;
                let registry = host.remote_services.lock().map_err(|_|503u16)?;
                let binding = registry.rust_provider_binding("mono.artwork-host-service", super::SERVICE).ok_or(503u16)?;
                life.authorize(&binding.plugin_id, &binding.instance_id, None).map_err(|_|503u16)?;
            }
            let domains = app.try_state::<Domains>().ok_or(503u16)?;
            let control = Control::new(Deadline::after(std::time::Duration::from_secs(5)));
            let (audio, artwork) = library_domain::track_artwork_source(&domains, id, &control)
                .map_err(|_|503u16)?.ok_or(404u16)?;
            let custom = artwork.as_deref().and_then(super::covers::display::parts)
                .is_some_and(|(area, _)| area == "custom-covers");
            if !custom {
                if let Ok(Some(cover)) = super::covers::read_cover_uncached(Path::new(&audio)) {
                    if cover.data.len() <= 32 * 1024 * 1024 {
                        if let Ok(mime) = image_mime(&cover.data) {
                            return Ok((mime, cover.data));
                        }
                    }
                }
            }
            uri = super::covers::display::url(&artwork.ok_or(404u16)?);
        }
        let (area, _) = super::covers::display::parts(&uri).ok_or(404u16)?;
        let root = if area == "custom-covers" {
            crate::paths::data(app.path()).map_err(|_|503u16)?
        } else {
            root
        };
        let mut target = path(&root, &uri).ok_or(404u16)?;
        let files = {
            let life = host.lifecycle.lock().map_err(|_|503u16)?;
            let registry = host.remote_services.lock().map_err(|_|503u16)?;
            let binding = registry.rust_provider_binding("mono.artwork-host-service", super::SERVICE).ok_or(503u16)?;
            let lease = life.authorize(&binding.plugin_id, &binding.instance_id, None).map_err(|_|503u16)?.lease();
            let scope = if area == "custom-covers" { root.join(&area) } else { root.clone() };
            super::super::storage_files::managed_scope(scope, &life, &registry).map_err(|_|503u16)?.bound_to(lease)
        };
        let original=tauri::Url::parse(&request.uri().to_string()).ok().is_some_and(|url|url.query_pairs().any(|(key,value)|key=="original" && value=="1"));
        if original || !files.exists(&target).map_err(|_|404u16)? {
            if let Some(original) = super::resolve::original(&root, &target) { target = original; }
        }
        let result = read(&files, &target)?;
        Ok(result)
    })();
    reply(request.method(),result)
}
fn reply(method:&Method,result:Result<(&'static str,Vec<u8>),u16>)->Response<Vec<u8>> {
    let (status, mime, bytes) = match result { Ok((mime, bytes)) => (200, mime, bytes), Err(status) => (status, "text/plain", Vec::new()) };
    Response::builder().status(status).header("Content-Type", mime)
        .header("Access-Control-Allow-Origin", "*").header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "no-store").header("Content-Length", bytes.len())
        .body(if method == Method::HEAD { Vec::new() } else { bytes }).unwrap()
}







#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn image_request_accepts_original_and_retry_queries() {
        let root=Path::new("cache");
        for query in ["original=1", "original=1&_r=1", "original=1&_r=2&monoCoverVersion=3"] {
            let uri=format!("http://mono-image.localhost/cover-thumbnails/cover.jpg?{query}");
            assert_eq!(path(root,&uri),Some(root.join("cover-thumbnails").join("cover.jpg")));
        }
        for query in ["original=other", "_r=other", "path=outside"] {
            assert!(path(root,&format!("http://mono-image.localhost/cover-thumbnails/cover.jpg?{query}")).is_none());
        }
    }
}
