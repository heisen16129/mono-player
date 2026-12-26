//! Images use Tauri's protocol dispatcher and authorized storage-files readers.
use http::{Request,Response,Method};
#[derive(Debug,PartialEq)]
enum Route{Cover,Background,Resource,Unknown}
fn route(path:&str)->Route{
    match path.split('/').nth(1){
        Some("cover-originals"|"cover-thumbnails"|"custom-covers")=>Route::Cover,
        Some("project"|"configured"|"theme-artwork"|"startup-preview")=>Route::Background,
        Some("resource")=>Route::Resource,
        _=>Route::Unknown,
    }
}
pub fn response(app:&crate::context::HostContext,scope:mono_ipc_protocol::desktop::WindowScope,request:Request<Vec<u8>>)->Response<Vec<u8>>{
    use mono_ipc_protocol::desktop::WindowScope;
    let path = request.uri().path();
    let allowed = if path.starts_with("/track-original/") {
        matches!(scope, WindowScope::Application | WindowScope::Desktop)
    } else { scope==WindowScope::Application || route(path)==Route::Cover };
    response_for_carrier(app,allowed,request)
}
pub fn response_for_carrier(app:&crate::context::HostContext,allowed:bool,request:Request<Vec<u8>>)->Response<Vec<u8>> {
    if request.uri().path().starts_with("/track-original/") {
        return super::super::artwork::protocol::response_for_carrier(app, allowed, request);
    }
    match route(request.uri().path()){
        Route::Cover=>return super::super::artwork::protocol::response_for_carrier(app,allowed,request),
        Route::Background=>return super::super::background_media::protocol::response_for_carrier(app,allowed,request),
        _=>{},
    }
    let result=(||->Result<(&'static str,Vec<u8>),u16>{
        if !allowed{return Err(403);}
        if request.method()!=Method::GET && request.method()!=Method::HEAD{return Err(405);}
        if request.uri().query().is_some(){return Err(404);}
        let id=request.uri().path().strip_prefix("/resource/").ok_or(404u16)?;
        if uuid::Uuid::parse_str(id).is_err(){return Err(404);}
        let host=app.try_state::<super::super::commands::HostState>().ok_or(503u16)?;
        let resources=host.file_resources.lock().map_err(|_|503u16)?;
        resources.as_ref().ok_or(404u16)?.image(id).map_err(|_|404u16)
    })();
    let(status,mime,bytes)=match result{Ok((mime,bytes))=>(200,mime,bytes),Err(status)=>(status,"text/plain",Vec::new())};
    Response::builder().status(status).header("Content-Type",mime).header("Content-Length",bytes.len())
        .header("Access-Control-Allow-Origin","*").header("X-Content-Type-Options","nosniff").header("Cache-Control","no-store")
        .body(if request.method()==Method::HEAD{Vec::new()}else{bytes}).unwrap()
}


