use super::{archive, dependencies, lifecycle::Lifecycle, manifest, package::VerifiedPackage, repository};
use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Result, Runtime};
use serde::Serialize;
use std::{collections::HashMap, path::Path};
use tauri::{http::{Method, Request, Response}, Manager};

struct CachedPage { package: VerifiedPackage, module_index: usize, bytes: usize, window: String, startup: bool, card_snapshot: Option<(super::gateway::Binding,serde_json::Value)> }
#[derive(Default)]
pub(crate) struct PageRegistry { pages: HashMap<String,CachedPage>, bytes: usize }
pub(crate) struct PreparedPage { package: VerifiedPackage, module_index: usize, grants: Vec<String>, startup: bool }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PageActivation {
    pub plugin_id: String,
    pub instance_id: String,
    pub package_revision: String,
    pub module_id: String,
    pub title: String,
    pub url: String,
    pub frame_url: String,
}

fn origin() -> &'static str {
    if cfg!(windows) { "http://mono-plugin.localhost/" } else { "mono-plugin://localhost/" }
}

pub(super) fn startup_module(manifest: &crate::models::plugin_host::Manifest) -> Option<(usize, i32)> {
    use crate::models::plugin_host::{PackageSlotKind, PackageSlotView};
    manifest.modules.iter().enumerate().find_map(|(index, module)| {
        if module.runtime != Runtime::IsolatedWeb { return None; }
        module.ui_slots.iter().filter(|slot| slot.slot == "startup.page"
            && slot.kind == PackageSlotKind::Single && slot.view == PackageSlotView::Page)
            .map(|slot| slot.order.unwrap_or_default()).min().map(|order| (index, order))
    })
}

pub(super) fn startup_packages(db: &super::storage::domain::Domains) -> Result<Vec<repository::Package>> {
    use super::{requests::Deadline, storage::{domain::package_catalog, sqlite::Control}};
    let control = Control::new(Deadline::after(std::time::Duration::from_secs(5)));
    let mut packages = package_catalog::list(db, &control)?;
    packages.retain(|item| item.trust != manifest::Trust::Builtin
        && item.desired == DesiredState::Enabled && item.data_version == item.manifest.data_version
        && startup_module(&item.manifest).is_some());
    packages.sort_by(|a, b| {
        let order = |item: &repository::Package| startup_module(&item.manifest).map(|(_, order)| order);
        order(a).cmp(&order(b)).then_with(|| a.manifest.id.cmp(&b.manifest.id))
    });
    Ok(packages)
}

pub(crate) fn prepare_startup(
    db: &super::storage::domain::Domains,
    root: &Path,
    services: &[crate::models::plugin_host::ServiceExport],
    selected: Option<&str>,
) -> Result<PreparedPage> {
    let mut failure = HostError::new(ErrorCode::NotFound, "No startup page is available");
    if let Some(id) = selected.filter(|id| *id != super::startup_styles::BUILTIN) {
        let stored = repository::get(db, id)?;
        if let Some(item) = stored.filter(|item| item.trust != manifest::Trust::Builtin
            && item.desired == DesiredState::Enabled && item.data_version == item.manifest.data_version
            && startup_module(&item.manifest).is_some())
        {
            match prepare_with_services(db, root, id, services) {
                Ok(mut page) if page.package.revision == item.revision => {
                    page.startup = true;
                    return Ok(page);
                }
                Ok(_) => failure = HostError::new(ErrorCode::Conflict, "Startup package revision changed"),
                Err(error) => failure = error,
            }
        }
    }
    // The bundled default follows the same page
    // registry and sandbox, but never need to be read from a user archive.
    match prepare_builtin_startup(db)? {
        Some(page) => Ok(page),
        None => Err(failure),
    }
}

fn prepare_builtin_startup(db: &impl repository::Catalog) -> Result<Option<PreparedPage>> {
    use super::manifest::Trust;
    let package = super::builtin_startup::package()?;
    let (module_index, _) = startup_module(&package.manifest)
        .ok_or_else(|| HostError::invalid("Bundled startup.page is missing"))?;
    if !package.files.contains_key(&package.manifest.modules[module_index].entry) {
        return Err(HostError::invalid("Bundled startup entry is missing"));
    }
    let id = &package.manifest.id;
    let current = repository::get(db, id)?;
    if current.as_ref().is_some_and(|item| item.trust != Trust::Builtin
        || item.desired == DesiredState::Disabled)
    {
        return Ok(None);
    }
    let unchanged = current.as_ref().is_some_and(|item| item.revision == package.revision
        && item.manifest == package.manifest && item.grants.is_empty());
    let configured = unchanged || db.batch(|storage| {
        let previous = repository::get(storage, id)?;
        if previous.as_ref().is_some_and(|item| item.trust != Trust::Builtin
            || item.desired == DesiredState::Disabled)
        {
            return Ok(false);
        }
        if previous.as_ref().is_none_or(|item| item.revision != package.revision
            || item.manifest != package.manifest || !item.grants.is_empty())
        {
            repository::install(storage, &package.manifest, &package.revision, Trust::Builtin)?;
            repository::authorize(storage, id, &package.revision, &[])?;
        }
        Ok(true)
    })?;
    Ok(configured.then_some(PreparedPage { package, module_index, grants: Vec::new(), startup: true }))
}

pub(crate) fn prepare_with_services(db: &impl crate::plugin_host::repository::Catalog, root: &Path, plugin_id: &str, services: &[crate::models::plugin_host::ServiceExport]) -> Result<PreparedPage> {
    let stored = repository::get(db,plugin_id)?.ok_or_else(|| HostError::new(ErrorCode::NotFound,"Plugin is not installed"))?;
    if plugin_id.starts_with("mono.") { return Err(HostError::new(ErrorCode::PermissionDenied,"Compiled builtins use their own runtime")); }
    if stored.desired != DesiredState::Enabled { return Err(HostError::new(ErrorCode::PluginDisabled,"Plugin has not been authorized")); }
    if stored.data_version != stored.manifest.data_version { return Err(HostError::new(ErrorCode::Conflict,"Plugin data migration is required")); }
    let mut pages = stored.manifest.modules.iter().enumerate().filter(|(_, module)| module.runtime == Runtime::IsolatedWeb);
    let (module_index, module) = pages.next().filter(|_| pages.next().is_none())
        .ok_or_else(|| HostError::new(ErrorCode::Unsupported,"This runtime requires exactly one isolated page module"))?;
    let entry = module.entry.to_ascii_lowercase();
    if !entry.ends_with(".html") && !entry.ends_with(".htm") {
        return Err(HostError::new(ErrorCode::Unsupported,"Isolated pages require an HTML entry"));
    }
    // Only the selected page is starting. A sibling service must already be
    // published before it can satisfy a required dependency.
    let mut page_manifest = stored.manifest.clone();
    page_manifest.modules = vec![module.clone()];
    dependencies::resolve(std::slice::from_ref(&page_manifest),services)?;
    let package = archive::load(root,plugin_id,&stored.revision)?;
    if package.manifest != stored.manifest {
        return Err(HostError::invalid("Installed manifest does not match its archive"));
    }
    Ok(PreparedPage {package,module_index,grants:stored.grants,startup:false})
}

impl PageRegistry {
    pub(crate) fn publish_card(&mut self, plugin:&str, instance:&str, publisher:&super::gateway::Binding, value:serde_json::Value)->Result<()> {
        if !self.owns_window("desktop-lyrics",plugin,instance){return Err(HostError::new(ErrorCode::PluginDisabled,"Desktop card has stopped"));}
        self.pages.get_mut(instance).unwrap().card_snapshot=Some((publisher.clone(),value));Ok(())
    }
    pub(crate) fn read_card(&self, lifecycle:&Lifecycle, plugin:&str, instance:&str)->Result<serde_json::Value> {
        if !self.owns_window("desktop-lyrics",plugin,instance){return Err(HostError::new(ErrorCode::PermissionDenied,"Caller is not an active desktop card"));}
        let (publisher,value)=self.pages.get(instance).unwrap().card_snapshot.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Desktop card snapshot is not ready"))?;
        let active=lifecycle.authorize(&publisher.plugin_id,&publisher.instance_id,Some("desktop.presentation.read"))?;
        if active.revision!=publisher.revision{return Err(HostError::new(ErrorCode::PluginDisabled,"Desktop card publisher changed"));}
        Ok(value.clone())
    }
    pub(crate) fn instance_ids(&self) -> Vec<String> { self.pages.keys().cloned().collect() }
    pub(crate) fn owns_window(&self, label: &str, plugin_id: &str, instance_id: &str) -> bool {
        self.pages.get(instance_id).is_some_and(|page|page.window == label && page.package.manifest.id == plugin_id)
    }
    // The caller module is read from host-owned verified page state, never
    // from the iframe's request parameters.
    pub(crate) fn module(&self,lifecycle:&Lifecycle,binding:&super::gateway::Binding)->Result<&str>{
        let instance=lifecycle.authorize(&binding.plugin_id,&binding.instance_id,None)?;
        if instance.revision!=binding.revision{return Err(HostError::new(ErrorCode::PluginDisabled,"Page revision changed"));}
        let page=self.pages.get(&binding.instance_id).filter(|page|page.package.manifest.id==binding.plugin_id && page.package.revision==binding.revision)
            .ok_or_else(||HostError::new(ErrorCode::PermissionDenied,"Remote service caller is not an active page"))?;
        Ok(&page.package.manifest.modules[page.module_index].id)
    }
    
    pub(super) fn start_page(&mut self, lifecycle: &mut Lifecycle, prepared: PreparedPage, window: &str, preview: bool, settings: bool) -> Result<PageActivation> {
        if prepared.startup {
            self.reset_pages(lifecycle, window, |page| page.startup)?;
        }
        let page_module = &prepared.package.manifest.modules[prepared.module_index];
        if preview || settings {
            let renderer = page_module.lyrics_renderer == Some(true);
            let background_preview = preview && !settings && page_module.lyrics_background == Some(true)
                && prepared.grants.iter().any(|grant| grant == "playback.read");
            if (window != "main" && !window.starts_with("web:")) || (!renderer && !background_preview) {
                return Err(HostError::new(ErrorCode::PermissionDenied, "Invalid lyrics preview or settings page"));
            }
        }
        if window == "lyrics-wallpaper" && (prepared.package.manifest.modules[prepared.module_index].desktop_wallpaper != Some(true)
            || !["desktop.wallpaper.open","desktop.presentation.read","services.call"].iter().all(|p|prepared.grants.iter().any(|g|g==p))) {
            return Err(HostError::new(ErrorCode::PermissionDenied,"Wallpaper requires an authorized contribution"));
        }
        if window == "desktop-lyrics" && (prepared.package.manifest.modules[prepared.module_index].desktop_card.is_none()
            || !["services.call","playback.read","lyrics.read"].iter().all(|p|prepared.grants.iter().any(|g|g==p))) {
            return Err(HostError::new(ErrorCode::PermissionDenied,"Desktop cards require an authorized contribution"));
        }
        let package = prepared.package;
        let bytes: usize = package.files.values().map(Vec::len).sum();
        if self.pages.len() >= 16 || self.bytes + bytes > 128 * 1024 * 1024 {
            return Err(HostError::new(ErrorCode::ServiceUnavailable,"Page resource budget exceeded"));
        }
        let mut grants: std::collections::BTreeSet<_> = prepared.grants.into_iter().collect();
        let instance = if let Some(owner)=window.strip_prefix("web:") {
            if settings {grants.retain(|grant|matches!(grant.as_str(),"playback.read"|"lyrics.read"|"files.read"|"config.read"|"config.write"|"services.call"|"storage.files.read"|"storage.files.write"|"storage.files.delete"));}
            else if preview {grants.retain(|grant|matches!(grant.as_str(),"playback.read"|"lyrics.read"|"files.read"|"config.read"));}
            lifecycle.start_for_owner(&package.manifest.id,&package.revision,grants,owner,preview,settings)?
        } else if settings {
            grants.retain(|grant| matches!(grant.as_str(), "playback.read" | "lyrics.read" | "files.read" | "config.read" | "config.write" | "services.call" | "storage.files.read" | "storage.files.write" | "storage.files.delete"));
            lifecycle.start_settings(&package.manifest.id,&package.revision,grants)?
        } else if preview {
            grants.retain(|grant| matches!(grant.as_str(), "playback.read" | "lyrics.read" | "files.read" | "config.read"));
            lifecycle.start_preview(&package.manifest.id,&package.revision,grants)?
        } else {
            lifecycle.start(&package.manifest.id,&package.revision,grants)?
        };
        let module = &package.manifest.modules[prepared.module_index];
        let mut url = tauri::Url::parse(origin()).unwrap();
        url.path_segments_mut().unwrap().pop_if_empty().push(&instance.instance_id).extend(module.entry.split('/'));
        let activation = PageActivation {plugin_id:package.manifest.id.clone(), instance_id:instance.instance_id.clone(),
            package_revision:package.revision.clone(),module_id:module.id.clone(),title:package.manifest.name.clone(),url:url.to_string(),
            frame_url:format!("{}{}/",origin(),instance.instance_id)};
        self.pages.insert(instance.instance_id,CachedPage {package,module_index:prepared.module_index,bytes,window:window.into(),startup:prepared.startup,card_snapshot:None});
        self.bytes += bytes;
        Ok(activation)
    }

    pub fn release(&mut self, instance_id: &str) {
        if let Some(page) = self.pages.remove(instance_id) { self.bytes -= page.bytes; }
    }

    pub(crate) fn reset_window(&mut self, lifecycle: &mut Lifecycle, window: &str) -> Result<()> {
        self.reset_pages(lifecycle, window, |_| true)
    }

    pub(crate) fn reset_application_pages(&mut self, lifecycle: &mut Lifecycle, window: &str) -> Result<()> {
        self.reset_pages(lifecycle, window, |page| !page.startup)
    }

    fn reset_pages(&mut self, lifecycle: &mut Lifecycle, window: &str, include: impl Fn(&CachedPage) -> bool) -> Result<()> {
        for id in self.pages.iter().filter(|(_, page)|page.window == window && include(page)).map(|(id, _)|id.clone()).collect::<Vec<_>>() {
            if let Some(instance) = lifecycle.snapshot().iter().find(|instance|instance.instance_id == id) {
                lifecycle.request_stop(&instance.plugin_id, &id)?;
                lifecycle.stopped(&instance.plugin_id, &id)?;
            }
            self.release(&id);
        }
        Ok(())
    }

    

    fn file(&self, lifecycle: &Lifecycle, instance_id: &str, path: &str) -> Result<Vec<u8>> {
        let page = self.pages.get(instance_id).ok_or_else(|| HostError::new(ErrorCode::NotFound,"Page instance is not active"))?;
        let instance = lifecycle.authorize(&page.package.manifest.id,instance_id,None)?;
        if instance.revision != page.package.revision { return Err(HostError::new(ErrorCode::PluginDisabled,"Page revision changed")); }
        page.package.files.get(path).cloned().ok_or_else(|| HostError::new(ErrorCode::NotFound,"Page resource is not in the verified archive"))
    }
}

fn resource_path(path: &str) -> Result<(&str,String)> {
    let (instance, encoded) = path.strip_prefix('/').and_then(|path| path.split_once('/'))
        .ok_or_else(|| HostError::invalid("Invalid page resource URL"))?;
    if instance.len() != 36 || uuid::Uuid::parse_str(instance).is_err() { return Err(HostError::invalid("Invalid page instance")); }
    let decoded = percent_encoding::percent_decode_str(encoded).decode_utf8().map_err(|_| HostError::invalid("Invalid resource encoding"))?;
    if !manifest::valid_path(&decoded) { return Err(HostError::invalid("Invalid page resource path")); }
    Ok((instance,decoded.into_owned()))
}

fn mime(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "html" | "htm" => "text/html; charset=utf-8", "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8", "json" => "application/json", "svg" => "image/svg+xml",
        "png" => "image/png", "jpg" | "jpeg" => "image/jpeg", "webp" => "image/webp", "gif" => "image/gif",
        "woff" => "font/woff", "woff2" => "font/woff2", _ => "application/octet-stream",
    }
}

fn denied(status: u16) -> Response<Vec<u8>> {
    Response::builder().status(status).header("Cache-Control","no-store").header("X-Content-Type-Options","nosniff")
        .header("Content-Security-Policy","sandbox; default-src 'none'")
        .body(Vec::new()).unwrap()
}

pub(crate) fn response(app: &tauri::AppHandle, label: &str, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    // A directory URL is reserved for the fixed host container. Keeping the
    // nested documents on one protocol site avoids WebView2 sending nested
    // cross-site script requests to the network instead of the URI handler.
    if uuid::Uuid::parse_str(request.uri().path().trim_matches('/')).is_ok() {
        return frame_response(app,label,request);
    }
    if !matches!(label,"main"|"lyrics-wallpaper") { return denied(403); }
    let Some(state) = app.try_state::<super::commands::HostState>() else { return denied(503); };
    let Ok(lifecycle) = state.lifecycle.lock() else { return denied(503); };
    let Ok(pages) = state.pages.lock() else { return denied(503); };
    serve(&lifecycle,&pages,label,origin(),request)
}

pub(crate) fn frame_response(app: &tauri::AppHandle, label: &str, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    if !matches!(label,"main"|"lyrics-wallpaper") { return denied(403); }
    if request.method() != Method::GET && request.method() != Method::HEAD { return denied(405); }
    let id = request.uri().path().trim_matches('/');
    if id.len() != 36 || uuid::Uuid::parse_str(id).is_err() { return denied(404); }
    let Some(state) = app.try_state::<super::commands::HostState>() else { return denied(503); };
    let Ok(lifecycle) = state.lifecycle.lock() else { return denied(503); };
    let Ok(pages) = state.pages.lock() else { return denied(503); };
    let Some(page) = pages.pages.get(id) else { return denied(404); };
    if page.window != label { return denied(403); }
    let entry = &page.package.manifest.modules[page.module_index].entry;
    if pages.file(&lifecycle,id,entry).is_err() { return denied(404); }
    frame_document(id,entry,origin(),request.method() == Method::HEAD)
}

fn frame_document(id: &str, entry: &str, base: &str, head: bool) -> Response<Vec<u8>> {
    let mut url = tauri::Url::parse(base).unwrap();
    url.path_segments_mut().unwrap().pop_if_empty().push(id).extend(entry.split('/'));
    let escaped = url.as_str().replace('&',"&amp;").replace('"',"&quot;").replace('<',"&lt;");
    let html = include_str!("page-frame.html").replace("__MONO_API_VERSION__",&crate::models::plugin_host::API_VERSION.to_string())
        .replace("__MONO_ENTRY_URL__",&escaped);
    // The fixed parent policy survives every child navigation. Package-owned
    // documents cannot replace this policy by navigating to another origin.
    let csp = format!("sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src {}{id}/; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",base);
    Response::builder().header("Content-Type","text/html; charset=utf-8").header("Content-Length",html.len())
        .header("Cache-Control","no-store").header("X-Content-Type-Options","nosniff").header("Content-Security-Policy",csp)
        .body(if head {Vec::new()} else {html.into_bytes()}).unwrap()
}

fn serve(lifecycle: &Lifecycle, pages: &PageRegistry, label: &str, base: &str, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    if request.method() != Method::GET && request.method() != Method::HEAD { return denied(405); }
    let Ok((instance,path)) = resource_path(request.uri().path()) else { return denied(404); };
    if !pages.pages.get(instance).is_some_and(|page| page.window == label) { return denied(403); }
    let Ok(body) = pages.file(&lifecycle,instance,&path) else { return denied(404); };
    let prefix = format!("{base}{instance}/");
    let local = pages.pages.get(instance).and_then(|page| {
        let connection = page.package.manifest.modules[page.module_index].loopback_connection.as_ref()?;
        let active = lifecycle.authorize(&page.package.manifest.id, instance, Some(manifest::LOOPBACK_CONNECT)).ok()?;
        if !active.permissions.contains("services.call") { return None; }
        Some(format!(" http://127.0.0.1:{} ws://127.0.0.1:{}", connection.port, connection.port))
    }).unwrap_or_default();
    let image_sources=PAGE_IMAGE_SOURCES;
    let csp = format!("sandbox allow-scripts; default-src 'none'; script-src {prefix}; style-src {prefix} 'unsafe-inline'; img-src {prefix} data:{image_sources}; font-src {prefix}; connect-src {prefix}{local}{image_sources}; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
    Response::builder().header("Content-Type",mime(&path)).header("Content-Length",body.len())
        .header("Cache-Control","no-store").header("X-Content-Type-Options","nosniff")
        .header("Access-Control-Allow-Origin","*").header("Content-Security-Policy",csp)
        .body(if request.method() == Method::HEAD {Vec::new()} else {body}).unwrap()
}



/// The HTTP adapter authenticates the capability before entering this archive reader.
pub(crate) fn browser_response(app:&tauri::AppHandle,owner:&str,base:&str,request:Request<Vec<u8>>)->Response<Vec<u8>> {
    let Some(state)=app.try_state::<super::commands::HostState>() else{return denied(503);};
    let Ok(life)=state.lifecycle.lock() else{return denied(503);};
    let Ok(pages)=state.pages.lock() else{return denied(503);};
    browser_serve(&life,&pages,owner,base,request)
}
fn browser_serve(life:&Lifecycle,pages:&PageRegistry,owner:&str,base:&str,request:Request<Vec<u8>>)->Response<Vec<u8>> {
    if request.method()!=Method::GET && request.method()!=Method::HEAD{return denied(405);}
    let label=format!("web:{owner}");
    if uuid::Uuid::parse_str(request.uri().path().trim_matches('/')).is_ok(){
        let id=request.uri().path().trim_matches('/');
        let Some(page)=pages.pages.get(id).filter(|page|page.window==label) else{return denied(403);};
        let entry=&page.package.manifest.modules[page.module_index].entry;
        if pages.file(life,id,entry).is_err(){return denied(404);}
        frame_document(id,entry,base,request.method()==Method::HEAD)
    }else{serve(life,pages,&label,base,request)}
}


































// All plugin pages can display source URLs and host-provided image resources.
const PAGE_IMAGE_SOURCES:&str=" http: https: mono-image: blob:";
#[cfg(test)]
mod startup_tests {
    use super::*;
    use crate::plugin_host::storage::domain::Domains;

    #[test]
    fn enabled_startup_package_survives_application_page_reset() {
        let source = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("plugins/mono-startup-screen/scan-source");
        let built = super::super::packager::build(&source).unwrap();
        let bytes = &built.bytes;
        let package = super::super::package::inspect(bytes, manifest::Trust::Untrusted, env!("CARGO_PKG_VERSION")).unwrap();
        let root = std::env::temp_dir().join(format!("mono-startup-test-{}", uuid::Uuid::new_v4()));
        let archives = root.join("plugin-packages");
        let plugin_root = archives.join(&package.manifest.id);
        std::fs::create_dir_all(&plugin_root).unwrap();
        let db = Domains::open(&root).unwrap();
        let id = &package.manifest.id;
        let revision = &package.revision;
        archive::persist(&plugin_root, revision, bytes).unwrap();
        repository::install(&db, &package.manifest, revision, manifest::Trust::Untrusted).unwrap();
        let default = prepare_startup(&db, &archives, &[], Some(id)).unwrap();
        assert_eq!(default.package.manifest.id, "mono.startup-ui");
        assert_eq!(default.package.manifest.modules[default.module_index].runtime, Runtime::IsolatedWeb);
        assert!(default.startup);
        assert!(default.grants.is_empty());
        repository::authorize(&db, id, revision, &[]).unwrap();
        let default = prepare_startup(&db, &archives, &[], None).unwrap();
        assert_eq!(default.package.manifest.id, "mono.startup-ui");
        let prepared = prepare_startup(&db, &archives, &[], Some(id)).unwrap();
        assert_eq!(&prepared.package.manifest.id, id);
        for selection in ["mono.startup-ui", "org.mono.unavailable-startup"] {
            let default = prepare_startup(&db, &archives, &[], Some(selection)).unwrap();
            assert_eq!(default.package.manifest.id, "mono.startup-ui");
        }
        let mut lifecycle = Lifecycle::default();
        let mut pages = PageRegistry::default();
        let page = pages.start_page(&mut lifecycle, prepared, "main", false, false).unwrap();
        pages.reset_application_pages(&mut lifecycle, "main").unwrap();
        lifecycle.ready(id, &page.instance_id).unwrap();
        let request = Request::builder().uri(format!("/{}/startup.js", page.instance_id)).body(Vec::new()).unwrap();
        let response = serve(&lifecycle, &pages, "main", origin(), request);
        assert_eq!(response.status().as_u16(), 200);
        assert!(String::from_utf8_lossy(response.body()).contains("startup.snapshot"));
        pages.reset_window(&mut lifecycle, "main").unwrap();
        assert!(lifecycle.authorize(id, &page.instance_id, None).is_err());
        assert!(!pages.owns_window("main", id, &page.instance_id));

        // Broken third-party archives fall back to the bundled contribution.
        std::fs::remove_file(plugin_root.join(format!("{revision}.mono-plugin"))).unwrap();
        let fallback = prepare_startup(&db, &archives, &[], Some(id)).unwrap();
        let browser_page = pages.start_page(&mut lifecycle, fallback, "web:test-owner", false, false).unwrap();
        assert_eq!(browser_page.plugin_id, "mono.startup-ui");
        let request = || Request::builder().uri(format!("/{}/index.html", browser_page.instance_id)).body(Vec::new()).unwrap();
        let base = "http://127.0.0.1:1420/pages/";
        assert_eq!(browser_serve(&lifecycle, &pages, "other-owner", base, request()).status().as_u16(), 403);
        let response = browser_serve(&lifecycle, &pages, "test-owner", base, request());
        assert_eq!(response.status().as_u16(), 200);
        assert!(response.headers()["content-security-policy"].to_str().unwrap().contains("sandbox allow-scripts"));
        assert!(String::from_utf8_lossy(response.body()).contains("startup.js"));
        assert!(prepare_with_services(&db, &archives, "mono.startup-ui", &[]).is_err());

        let control = super::super::storage::sqlite::Control::new(
            super::super::requests::Deadline::after(std::time::Duration::from_secs(5))
        );
        super::super::storage::domain::package_catalog::disable(
            &db,
            crate::models::sqlite_domain::PackageKey {id: browser_page.plugin_id.clone(), revision: browser_page.package_revision.clone()},
            &control,
        ).unwrap();
        assert!(prepare_startup(&db, &archives, &[], None).is_err());
        pages.reset_window(&mut lifecycle, "web:test-owner").unwrap();
        drop(db);
        let _ = std::fs::remove_dir_all(root);
    }
}
#[cfg(test)]
mod image_tests {
    #[test]
    fn plugin_pages_share_remote_and_local_image_sources() {
        for scheme in ["http:","https:","mono-image:","blob:"] {
            assert!(super::PAGE_IMAGE_SOURCES.split_whitespace().any(|source|source==scheme));
        }
    }
}
