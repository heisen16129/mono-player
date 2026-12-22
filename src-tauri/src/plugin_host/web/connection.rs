use super::{assembly::State,auth::{self,COOKIE},operations,resources};
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::host_operations::Caller};
use axum::{Router,routing::{get,post},extract::{State as Extract,Path,Query,DefaultBodyLimit,ws::{WebSocketUpgrade,WebSocket,Message}},http::{HeaderMap,Method,StatusCode},response::{Response,IntoResponse},Json};
use serde::Deserialize;
use serde_json::{Value,json};
use std::{sync::atomic::Ordering,time::{Duration,Instant}};

#[derive(Clone)]
struct AuthState {sessions:std::sync::Arc<std::sync::Mutex<auth::Sessions>>,origins:Vec<String>}
impl axum::extract::FromRef<State> for AuthState {
    fn from_ref(state:&State)->Self{Self{sessions:state.sessions.clone(),origins:state.origins.clone()}}
}
pub(super) fn routes(state:State)->Result<Router<State>> {
    let routes=Router::new()
        .route("/api/mono/runtime",get(info))
        .route("/api/mono/auth/exchange",post(exchange))
        .route("/api/mono/page",post(open_page))
        .route("/api/mono/host/{*operation}",post(invoke))
        .route("/api/mono/events",get(events))
        .layer(DefaultBodyLimit::max(8*1024*1024));
    super::components::registered(&state.app,"mono.web-connection")?;
    let leases=super::components::leases_for(&state.app,&["mono.web-connection"]);
    let dependants=super::components::leases_for(&state.app,&["mono.web-runtime"]);
    tauri::async_runtime::spawn(async move {
        wait_for_stop(leases).await;
        close_all(&state);
        super::components::retire(&state.app,&dependants);
    });
    Ok(routes)
}
async fn wait_for_stop(leases:Vec<std::sync::Weak<std::sync::atomic::AtomicBool>>) {
    loop {
        if leases.is_empty() || leases.iter().any(|lease|!lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))){return;}
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Browser session unavailable")}
pub(super) fn response(result:Result<Value>)->Response {
    let(status,value)=match result {
        Ok(data)=>(StatusCode::OK,json!({"code":1,"message":"操作成功","data":data})),
        Err(error)=>(if error.code==ErrorCode::PermissionDenied{StatusCode::FORBIDDEN}else{StatusCode::OK},json!({"code":error.code.response_code(),"message":error.message,"data":error.details})),
    };
    (status,[("Cache-Control","no-store"),("X-Content-Type-Options","nosniff")],Json(value)).into_response()
}
fn header<'a>(headers:&'a HeaderMap,name:&str)->Result<&'a str>{headers.get(name).and_then(|value|value.to_str().ok()).ok_or_else(auth::denied)}
pub(super) fn origin(state:&State,headers:&HeaderMap,write:bool)->Result<()> {
    check_origin(&state.origins,headers,write)
}
fn check_origin(origins:&[String],headers:&HeaderMap,write:bool)->Result<()> {
    let host=header(headers,"host")?;
    if !origins.iter().any(|origin|origin.strip_prefix("http://")==Some(host)) {
        return Err(auth::denied());
    }
    if let Some(origin)=headers.get("origin") {
        if !origin.to_str().ok().is_some_and(|origin|origins.iter().any(|allowed|allowed==origin)){return Err(auth::denied());}
    }else if write{return Err(auth::denied());}
    Ok(())
}
fn cookie(headers:&HeaderMap)->Result<String> {
    let value=header(headers,"cookie")?;
    let prefix=format!("{COOKIE}=");
    let mut matches=value.split(';').filter_map(|pair|pair.trim().strip_prefix(&prefix));
    let token=matches.next().filter(|token|token.len()==64 && token.bytes().all(|byte|byte.is_ascii_hexdigit())).ok_or_else(auth::denied)?;
    if matches.next().is_some(){return Err(auth::denied());}
    Ok(token.to_owned())
}
async fn info(Extract(state):Extract<AuthState>,headers:HeaderMap)->Response {
    response((||{check_origin(&state.origins,&headers,false)?;let login=cookie(&headers)?;let sessions=state.sessions.lock().map_err(|_|unavailable())?;let session=sessions.login(&login)?;
        Ok(json!({"apiVersion":2,"webVersion":1,"csrf":session.csrf,"capabilities":{"nativeWindows":false,"systemFonts":false}}))})())
}
#[derive(Deserialize)]#[serde(deny_unknown_fields)]struct Token {token:String}
async fn exchange(Extract(state):Extract<AuthState>,headers:HeaderMap,body:std::result::Result<Json<Token>,axum::extract::rejection::JsonRejection>)->Response {
    let result=(||{check_origin(&state.origins,&headers,true)?;let token=body.map_err(|_|HostError::invalid("Invalid authentication request"))?.0.token;
        state.sessions.lock().map_err(|_|unavailable())?.exchange(&token)})();
    match result {
        Ok((login,csrf))=>{let mut reply=response(Ok(json!({"csrf":csrf})));reply.headers_mut().insert("Set-Cookie",format!("{COOKIE}={login}; HttpOnly; SameSite=Strict; Path=/api/mono; Max-Age=43200").parse().unwrap());reply},
        Err(error)=>response(Err(error)),
    }
}
async fn open_page(Extract(state):Extract<AuthState>,headers:HeaderMap)->Response {
    response((||{check_origin(&state.origins,&headers,true)?;let login=cookie(&headers)?;let csrf=header(&headers,"x-mono-csrf")?;
        let owner=state.sessions.lock().map_err(|_|unavailable())?.open(&login,csrf)?;Ok(json!({"page":owner}))})())
}
fn authorize_page<'a>(sessions:&'a auth::Sessions,headers:&HeaderMap,operation:&str)->Result<&'a auth::Page> {
    let login=cookie(headers)?;
    let session=sessions.login(&login)?;session.authorize_control(operation)?;
    if session.csrf!=header(headers,"x-mono-csrf")?{return Err(auth::denied());}
    sessions.page(&login,header(headers,"x-mono-page")?)
}
fn caller(state:&State,headers:&HeaderMap,operation:&str)->Result<Caller> {
    origin(state,headers,true)?;let owner=header(headers,"x-mono-page")?;
    let sessions=state.sessions.lock().map_err(|_|unavailable())?;
    let page=authorize_page(&sessions,headers,operation)?;
    if !page.connected{return Err(HostError::new(ErrorCode::ServiceUnavailable,"Browser event connection is not ready"));}
    let(sender,alive,mutation)=(page.sender.clone(),page.alive.clone(),page.mutation.clone());
    let target=state.clone();let page_id=owner.to_owned();let live=alive.clone();
    Ok(Caller::Browser{app:state.app.clone(),owner:owner.into(),alive,mutation,sink:std::sync::Arc::new(move|mut frame|{
        if !live.load(Ordering::Acquire){return;}
        if resources::publish(&target,&page_id,&mut frame).is_err() || sender.try_send(frame).is_err(){live.store(false,Ordering::Release);}
    })})
}
async fn invoke(Extract(state):Extract<State>,Path(operation):Path<String>,headers:HeaderMap,body:std::result::Result<Json<Value>,axum::extract::rejection::JsonRejection>)->Response {
    let mut params=match body {Ok(Json(value))=>value,Err(_)=>return response(Err(HostError::invalid("Invalid JSON request")))};
    let access=if operation=="request" && params["pluginId"].as_str()==Some(crate::plugin_host::runtime_log::CONSUMER) {"runtime-log"} else {&operation};
    let caller=match caller(&state,&headers,access){Ok(caller)=>caller,Err(error)=>return response(Err(error))};
    if operation == "client/read" {
        // Send verified bytes directly rather than expanding multi-megabyte JavaScript into a JSON byte array.
        return match operations::read_client(&state, caller, params).await {
            Ok(bytes) => ([
                ("Content-Type", "application/octet-stream"),
                ("Cache-Control", "no-store"),
                ("X-Content-Type-Options", "nosniff"),
            ], bytes).into_response(),
            Err(error) => response(Err(error)),
        };
    }
    let Caller::Browser{owner,..}=&caller else{unreachable!()};let owner=owner.clone();
    if let Err(error)=resources::restore(&state,&owner,&mut params){return response(Err(error));}
    let mut result=operations::execute(&state,caller,operation,params).await;
    if let Ok(value)=&mut result {if let Err(error)=resources::publish(&state,&owner,value){result=Err(error);}}
    response(result)
}
#[derive(Deserialize)]struct EventQuery{page:String}
async fn events(Extract(state):Extract<State>,headers:HeaderMap,Query(query):Query<EventQuery>,ws:WebSocketUpgrade)->Response {
    let receiver=event_receiver(&AuthState{sessions:state.sessions.clone(),origins:state.origins.clone()},&headers,&query.page);
    match receiver {Ok(receiver)=>ws.on_upgrade(move|socket|socket_loop(state,query.page,socket,receiver)),Err(error)=>response(Err(error))}
}
fn event_receiver(state:&AuthState,headers:&HeaderMap,owner:&str)->Result<tokio::sync::mpsc::Receiver<Value>> {
        check_origin(&state.origins,headers,true)?;let login=cookie(headers)?;
        let mut sessions=state.sessions.lock().map_err(|_|unavailable())?;sessions.page(&login,owner)?;
        let page=sessions.pages.get_mut(owner).unwrap();
        if page.connected{return Err(HostError::new(ErrorCode::Conflict,"Page already connected"));}
        page.connected=true;page.receiver.take().ok_or_else(unavailable)
}
async fn socket_loop(state:State,owner:String,mut socket:WebSocket,mut receiver:tokio::sync::mpsc::Receiver<Value>) {
    pump_socket(AuthState{sessions:state.sessions.clone(),origins:state.origins.clone()},&owner,&mut socket,&mut receiver).await;
    close(&state,&owner);
}
async fn pump_socket(state:AuthState,owner:&str,socket:&mut WebSocket,receiver:&mut tokio::sync::mpsc::Receiver<Value>) {
    let mut heartbeat=tokio::time::interval(Duration::from_secs(15));let mut last=Instant::now();
    loop {
        tokio::select! {
            message=socket.recv()=>match message {
                Some(Ok(Message::Text(text))) if text=="ping"=>{last=Instant::now();if socket.send(Message::Text("pong".into())).await.is_err(){break;}},
                Some(Ok(Message::Pong(_)))=>{last=Instant::now();},
                Some(Ok(Message::Close(_)))|None|Some(Err(_))=>break,
                _=>break,
            },
            frame=receiver.recv()=>{let Some(frame)=frame else{break;};if socket.send(Message::Text(frame.to_string().into())).await.is_err(){break;}},
            _=heartbeat.tick()=>{
                let valid=state.sessions.lock().ok().is_some_and(|sessions|sessions.pages.get(owner).is_some_and(|page|sessions.page(&page.login,owner).is_ok()));
                if !valid || last.elapsed()>Duration::from_secs(45){break;}
                if socket.send(Message::Ping(Vec::new().into())).await.is_err(){break;}
            },
        }
    }
}
fn detach_page(sessions:&std::sync::Mutex<auth::Sessions>,owner:&str)->Option<auth::Page> {
    let page=sessions.lock().ok().and_then(|mut sessions|sessions.pages.remove(owner));
    if let Some(page)=&page {page.alive.store(false,Ordering::Release);}
    page
}
fn close(state:&State,owner:&str) {
    let page=detach_page(&state.sessions,owner);
    if let Some(page)=page {
        page.alive.store(false,Ordering::Release);let owner=owner.to_owned();let app=state.app.clone();let mutation=page.mutation.clone();
        tauri::async_runtime::spawn_blocking(move||{let _guard=mutation.lock();operations::retire(&app,&owner);});
    }
}
pub(super) fn expire(state:&State){
    let stale=state.sessions.lock().map(|sessions|sessions.pages.iter().filter(|(_,page)|!page.alive.load(Ordering::Acquire) || (!page.connected && page.created.elapsed()>Duration::from_secs(30)) || sessions.login(&page.login).is_err()).map(|(id,_)|id.clone()).collect::<Vec<_>>()).unwrap_or_default();
    for owner in stale{close(state,&owner);}
}
fn drain_sessions(sessions:&std::sync::Mutex<auth::Sessions>)->Vec<auth::Page> {
    sessions.lock().map(|mut sessions|{sessions.stop();sessions.pages.drain().map(|(_,page)|page).collect()}).unwrap_or_default()
}
pub(super) fn close_all(state:&State){
    for page in drain_sessions(&state.sessions) {
        let app=state.app.clone();
        tauri::async_runtime::spawn_blocking(move||{
            let _guard=page.mutation.lock();operations::retire(&app,&page.owner);
        });
    }
}
pub(super) async fn image(Extract(state):Extract<State>,Path((owner,token)):Path<(String,String)>,method:Method,headers:HeaderMap)->Response {
    let source=state.sessions.lock().ok().and_then(|sessions|resources::authorized_source(&sessions,&owner,&token).ok());
    if source.as_ref().is_some_and(|source|source.starts_with("http://127.0.0.1:")) {
        return super::file_resource::read(&state,&owner,&token,source.unwrap(),method,headers).await;
    }
    resources::read(&state,&owner,&token,method,headers.get(axum::http::header::RANGE))
}





























































































































































