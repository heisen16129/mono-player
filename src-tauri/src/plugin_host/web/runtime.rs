use super::assembly::State;
use tauri::Manager;
use axum::{extract::State as Extract,http::{Method,Uri},response::Response,body::Body};

pub(super) async fn serve(Extract(state):Extract<State>,method:Method,uri:Uri)->Response {
    if !active(&state) {return unavailable();}
    if method!=Method::GET && method!=Method::HEAD {return Response::builder().status(405).body(Body::empty()).unwrap();}
    if uri.path().starts_with("/api/"){return Response::builder().status(404).body(Body::empty()).unwrap();}
    let path=uri.path().trim_start_matches('/');
    if path.split('/').any(|part|part=="..") || path.contains(['\\','\0']) {return Response::builder().status(404).body(Body::empty()).unwrap();}
    let name=if path.is_empty(){"index.html"}else{path};
    let asset=state.app.asset_resolver().get(name.to_owned());
    match asset {
        Some(asset)=>Response::builder().header("Content-Type",asset.mime_type).header("X-Content-Type-Options","nosniff")
            .header("Cache-Control",if name=="index.html"{"no-store"}else{"public, max-age=31536000, immutable"})
            .body(if method==Method::HEAD{Body::empty()}else{Body::from(asset.bytes)}).unwrap(),
        None=>Response::builder().status(404).body(Body::from("Frontend resources unavailable; build the frontend first")).unwrap(),
    }
}

pub(super) fn routes(state:&State,routes:axum::Router<State>)->Result<axum::Router<State>,String> {
    if cfg!(debug_assertions) {
        check_development(state.origins.last().ok_or("Frontend origin unavailable")?)?;
    } else {
        let asset=state.app.asset_resolver().get("index.html".into());
        let bytes=asset.as_ref().map(|asset|asset.bytes.as_slice());
        validate_entry(bytes)?;
        validate_assets(bytes.unwrap(),|name|state.app.asset_resolver().get(name.into()).is_some())?;
    }
    let pages=axum::Router::new().route("/api/mono/resource/{owner}/{token}",axum::routing::get(super::connection::image))
        .route("/api/mono/plugin/{owner}/{token}/{*path}",axum::routing::get(super::connection::plugin)).fallback(serve);
    super::components::registered(&state.app,"mono.web-runtime").map_err(|error|error.message)?;
    let leases=super::components::leases_for(&state.app,&["mono.web-runtime"]);
    state.app.manage(RuntimeLease(leases.clone()));
    Ok(routes.merge(gate(pages,leases)))
}
fn check_development(origin:&str)->Result<(),String> {
    let response=reqwest::blocking::Client::builder().timeout(std::time::Duration::from_secs(3)).redirect(reqwest::redirect::Policy::none()).build().map_err(|_|"Cannot initialize frontend check")?
        .get(origin).send().map_err(|_|"Development frontend is not ready; start Vite first")?;
    if !response.status().is_success(){return Err("Development frontend returned an error".into());}
    if !response.headers().get("content-type").and_then(|value|value.to_str().ok()).is_some_and(|value|value.starts_with("text/html")){return Err("Development frontend did not return HTML".into());}
    let body=response.bytes().map_err(|_|"Cannot read development frontend")?;
    validate_entry(Some(&body))
}
fn validate_assets(bytes:&[u8],exists:impl Fn(&str)->bool)->Result<(),String> {
    let html=std::str::from_utf8(bytes).map_err(|_|"Frontend entry must be UTF-8")?;
    let tags=regex::Regex::new(r#"(?is)<(?:script|link)\b[^>]*>"#).unwrap();
    let attribute=regex::Regex::new(r#"(?:src|href)\s*=\s*["']([^"']+)["']"#).unwrap();
    for tag in tags.find_iter(html){
        if let Some(capture)=attribute.captures(tag.as_str()) {
            let name=capture[1].split(['?','#']).next().unwrap().trim_start_matches('/');
            if name.contains("://") || name.split('/').any(|part|part=="..") || !exists(name){return Err("Frontend referenced resource is unavailable".into());}
        }
    }
    Ok(())
}
fn validate_entry(bytes:Option<&[u8]>)->Result<(),String> {
    if bytes.is_none_or(|bytes|bytes.is_empty()){return Err("Frontend entry is missing; build the frontend first".into());}
    Ok(())
}
pub(super) fn publish(frontend:&str,entry:&str,open_browser:bool) {
    super::super::runtime_log::write("info", "web-startup", format_args!("[mono.web-runtime] Ready: {frontend} (browser carrier)"));
    if open_browser {
        let result=try_open(entry,open);
        if !result{eprintln!("[mono.web-runtime] Cannot open browser; the Web service remains running");}
    }
}
fn try_open(entry:&str,opener:impl FnOnce(&str)->std::io::Result<()>)->bool {opener(entry).is_ok()}
struct RuntimeLease(Vec<std::sync::Weak<std::sync::atomic::AtomicBool>>);
fn live(leases:&[std::sync::Weak<std::sync::atomic::AtomicBool>])->bool {
    !leases.is_empty() && leases.iter().all(|lease|lease.upgrade().is_some_and(|lease|lease.load(std::sync::atomic::Ordering::Acquire)))
}
fn active(state:&State)->bool {state.app.try_state::<RuntimeLease>().is_some_and(|lease|live(&lease.0))}
fn unavailable()->Response {Response::builder().status(503).header("Cache-Control","no-store").body(Body::empty()).unwrap()}
fn gate<S:Clone+Send+Sync+'static>(routes:axum::Router<S>,leases:Vec<std::sync::Weak<std::sync::atomic::AtomicBool>>)->axum::Router<S> {
    routes.layer(axum::middleware::from_fn(move|request:axum::extract::Request,next:axum::middleware::Next|{
        let leases=leases.clone();async move{if !live(&leases){unavailable()}else{next.run(request).await}}
    }))
}
fn open(entry:&str)->std::io::Result<()> {
    #[cfg(windows)] {use std::os::windows::process::CommandExt;std::process::Command::new("rundll32.exe").creation_flags(0x08000000).args(["url.dll,FileProtocolHandler",entry]).spawn()?;}
    #[cfg(not(windows))] {let program=if cfg!(target_os="macos"){"open"}else{"xdg-open"};std::process::Command::new(program).arg(entry).spawn()?;}
    Ok(())
}






































