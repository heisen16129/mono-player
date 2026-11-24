//! Same-origin transport for host-issued streaming file URLs; no arbitrary URL proxy.
use super::{assembly::State,resources};
use axum::{body::Body,http::{HeaderMap,Method},response::Response};
use tauri::Manager;
use std::{sync::atomic::Ordering,time::Duration};

pub(super) async fn read(state:&State,owner:&str,token:&str,source:String,method:Method,headers:HeaderMap)->Response {
    let alive={
        let Ok(sessions)=state.sessions.lock() else{return resources::failure(503);};
        if resources::authorized_source(&sessions,owner,token).as_ref()!=Ok(&source){return resources::failure(403);}
        sessions.pages[owner].alive.clone()
    };
    {
        let host=state.app.state::<crate::plugin_host::commands::HostState>();
        let Ok(files)=host.file_resources.lock() else{return resources::failure(503);};
        if !files.as_ref().is_some_and(|files|files.owns_url(&source)){return resources::failure(404);}
    }
    let app=state.app.clone();let issued_source=source.clone();
    let valid=std::sync::Arc::new(move||{
        if !alive.load(Ordering::Acquire){return false;}
        let host=app.state::<crate::plugin_host::commands::HostState>();
        host.file_resources.lock().ok().is_some_and(|files|files.as_ref().is_some_and(|files|files.owns_url(&issued_source)))
    });
    forward(source,method,headers,valid).await
}

async fn forward(source:String,method:Method,headers:HeaderMap,valid:std::sync::Arc<dyn Fn()->bool+Send+Sync>)->Response {
    if !valid(){return resources::failure(403);}
    let Ok(client)=reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).connect_timeout(Duration::from_secs(3)).read_timeout(Duration::from_secs(30)).build() else{return resources::failure(503);};
    let mut request=client.request(method.clone(),source);
    if let Some(range)=headers.get("range"){request=request.header("range",range);}
    let Ok(upstream)=request.send().await else{return resources::failure(503);};
    if !valid(){return resources::failure(403);}
    let mut reply=Response::builder().status(upstream.status()).header("Cache-Control","no-store").header("X-Content-Type-Options","nosniff");
    for name in ["content-type","content-length","content-range","accept-ranges"] {
        if let Some(value)=upstream.headers().get(name){reply=reply.header(name,value);}
    }
    let body=if method==Method::HEAD {Body::empty()} else {
        Body::from_stream(futures_util::stream::try_unfold(upstream,move|mut upstream|{
            let valid=valid.clone();async move {
                if !valid(){return Err(std::io::Error::other("File resource revoked"));}
                let chunk=upstream.chunk().await.map_err(std::io::Error::other)?;
                if !valid(){return Err(std::io::Error::other("File resource revoked"));}
                Ok(chunk.map(|chunk|(chunk,upstream)))
            }
        }))
    };
    reply.body(body).unwrap()
}










































