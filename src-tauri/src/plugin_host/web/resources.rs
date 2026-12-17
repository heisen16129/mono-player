use super::{assembly::State,auth::{self,Page}};
use serde_json::Value;
use axum::{http::{Method,Request,StatusCode},response::Response,body::Body};
use crate::models::plugin_host::{HostError,ErrorCode,Result};
use tauri::Manager;

fn capability(page:&mut Page,source:&str)->Result<String> {
    if let Some((id,_))=page.resources.iter().find(|(_,value)|value.as_str()==source){return Ok(id.clone());}
    if page.resources.len()>=16384 {return Err(HostError::new(ErrorCode::ServiceUnavailable,"Browser resource catalog is full; reconnect to release it"));}
    let id=auth::id();page.resources.insert(id.clone(),source.into());Ok(id)
}
pub(super) fn publish(state:&State,owner:&str,value:&mut Value)->Result<()> {
    let mut sessions=state.sessions.lock().map_err(|_|auth::denied())?;
    let page=sessions.pages.get(owner).ok_or_else(auth::denied)?;
    sessions.page(&page.login,owner)?;
    let page=sessions.pages.get_mut(owner).ok_or_else(auth::denied)?;
    let host=state.app.state::<crate::plugin_host::commands::HostState>();
    let files=host.file_resources.lock().map_err(|_|auth::denied())?;
    rewrite_files(page,value,&|source|files.as_ref().is_some_and(|files|files.owns_url(source)))
}




fn rewrite_files(page:&mut Page,value:&mut Value,is_file:&impl Fn(&str)->bool)->Result<()> {
        match value {
            Value::String(source)=>{
                let Ok(url)=tauri::Url::parse(source) else{return Ok(());};
                if url.host_str()==Some("mono-image.localhost") || url.scheme()=="mono-image" || is_file(source) {
                    let variant = if url.path().starts_with("/track-original/") { "?variant=original" }
                        else if url.path().contains("cover-thumbnails") { "?variant=thumbnail" }
                        else { "" };
                    let id=capability(page,source)?;*source=format!("/api/mono/resource/{}/{id}{variant}",page.owner);
                } else if url.host_str()==Some("mono-plugin.localhost") || url.scheme()=="mono-plugin" {
                    let path=url.path().trim_start_matches('/');
                    let instance=path.split('/').next().unwrap_or("");
                    if uuid::Uuid::parse_str(instance).is_err(){return Ok(());}
                    let id=capability(page,&format!("plugin:{instance}"))?;
                    *source=format!("/api/mono/plugin/{}/{id}/{path}",page.owner);
                }
            },
            Value::Array(values)=>for value in values{rewrite_files(page,value,is_file)?},
            Value::Object(values)=>for value in values.values_mut(){rewrite_files(page,value,is_file)?},
            _=>{},
        }
        Ok(())
}

/// Resolve only capabilities issued to this authenticated page; never accept a disk path.
pub(super) fn restore(state:&State,owner:&str,value:&mut Value)->Result<()> {
    let sessions=state.sessions.lock().map_err(|_|auth::denied())?;
    let page=sessions.pages.get(owner).ok_or_else(auth::denied)?;
    sessions.page(&page.login,owner)?;
    walk(page,value)
}
fn walk(page:&Page,value:&mut Value)->Result<()> {
        match value {
            Value::String(source) if source.starts_with("/api/mono/resource/")=>{
                let path=source.split('?').next().unwrap();
                let prefix=format!("/api/mono/resource/{}/",page.owner);
                let token=path.strip_prefix(&prefix).ok_or_else(auth::denied)?;
                *source=page.resources.get(token).ok_or_else(auth::denied)?.clone();
            },
            Value::Array(values)=>for value in values{walk(page,value)?},
            Value::Object(values)=>for value in values.values_mut(){walk(page,value)?},
            _=>{},
        }
        Ok(())
}

pub(super) fn read(state:&State,owner:&str,token:&str,plugin_path:Option<&str>,method:Method,range:Option<&axum::http::HeaderValue>)->Response {
    let source={
        let Ok(sessions)=state.sessions.lock() else{return failure(503);};
        match authorized_source(&sessions,owner,token){Ok(source)=>source,Err(status)=>return failure(status)}
    };
    let result=if let Some(path)=plugin_path {
        let Some(instance)=source.strip_prefix("plugin:") else{return failure(403);};
        if path.split('/').next()!=Some(instance){return failure(403);}
        let request=match Request::builder().method(method).uri(format!("http://mono-plugin.localhost/{path}")).body(Vec::new()){Ok(request)=>request,Err(_)=>return failure(404)};
        // The base used by generated sandbox documents includes the per-instance capability.
        let base=format!("{}/api/mono/plugin/{owner}/{token}/",state.origins.last().unwrap());
        crate::plugin_host::pages::browser_response(&state.app,owner,&base,request)
    }else{
        let mut builder=Request::builder().method(method).uri(source);
        if let Some(value)=range { builder=builder.header(axum::http::header::RANGE,value); }
        let request=match builder.body(Vec::new()){Ok(request)=>request,Err(_)=>return failure(404)};
        crate::plugin_host::storage_files::image_protocol::response_for_carrier(&state.app,true,request)
    };
    let(parts,bytes)=result.into_parts();Response::from_parts(parts,Body::from(bytes))
}
pub(super) fn authorized_source(sessions:&auth::Sessions,owner:&str,token:&str)->std::result::Result<String,u16> {
    let page=sessions.pages.get(owner).ok_or(403u16)?;
    sessions.page(&page.login,owner).map_err(|_|403u16)?;
    page.resources.get(token).cloned().ok_or(404u16)
}
pub(super) fn failure(status:u16)->Response {Response::builder().status(StatusCode::from_u16(status).unwrap()).header("Cache-Control","no-store").body(Body::empty()).unwrap()}








































