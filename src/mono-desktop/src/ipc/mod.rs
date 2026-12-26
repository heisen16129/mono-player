//! Desktop IPC client for the native host. It owns no application data or playback state.
mod process;
pub(crate) use process::launch;
use mono_ipc_protocol::{desktop::{Client,Server,VERSION,Window,WindowScope},pipe,ErrorCode,RemoteError,Request,API_VERSION};
use serde_json::{json,Value};
use std::{collections::HashMap,sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},time::{Duration,Instant},io};
use tauri::{Emitter,Manager};
use tokio::sync::mpsc;
use base64::{engine::general_purpose::STANDARD,Engine};
type Reply=Result<Value,RemoteError>;
type Pending=HashMap<String,std::sync::mpsc::SyncSender<Reply>>;
#[derive(Clone)]pub(crate) struct Connection{inner:Arc<Inner>}
struct Inner{out:mpsc::UnboundedSender<Client>,pending:Mutex<Pending>,windows:Mutex<HashMap<String,Window>>,alive:AtomicBool}
fn failure(message:impl ToString)->RemoteError{RemoteError::new(ErrorCode::ServiceUnavailable,message.to_string())}
impl Connection{
    pub fn connect(app:&tauri::AppHandle)->Result<Self,String>{
        let sid=pipe::user_sid().map_err(|e|e.to_string())?;
        let runtime=tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|e|e.to_string())?;
        let providers=app.state::<crate::plugins::Registry>().registrations();
        let client=runtime.block_on(async{
            let deadline=Instant::now()+Duration::from_secs(35);let mut started=false;
            loop{
                let address=pipe::address(&sid,crate::paths::discover().as_deref());
                match pipe::client::connect(&address).await{
                    Ok(mut client)=>{
                        pipe::write(&mut client,&Client::Connect{version:VERSION,providers:providers.clone()}).await.map_err(|e|e.to_string())?;
                        match tokio::time::timeout(Duration::from_secs(3),pipe::read::<Server>(&mut client)).await{Ok(Ok(Server::Connected{version})) if version==VERSION=>break Ok(client),_=>break Err("Mono host rejected the desktop connection".into())}
                    },
                    Err(error) if error.kind()==io::ErrorKind::NotFound||pipe::disconnected(&error)=>{},
                    Err(error) if error.kind()==io::ErrorKind::TimedOut=>{},
                    Err(error)=>break Err(error.to_string()),
                }
                if !started {launch(&["--headless".into(),"--profile".into(),"all".into(),"--desktop-start".into(),std::process::id().to_string()],false,false)?;started=true;}
                if Instant::now()>=deadline{break Err("Timed out waiting for Mono host".into());}
                tokio::time::sleep(Duration::from_millis(150)).await;
            }
        })?;
        // Native lifecycle notifications must never be dropped on a full request queue.
        // Forward requests are separately bounded by pending (128), reverse calls by Host (64).
        let(out,mut rx)=mpsc::unbounded_channel();let inner=Arc::new(Inner{out,pending:Mutex::default(),windows:Mutex::default(),alive:AtomicBool::new(true)});let current=inner.clone();let app=app.clone();
        std::thread::Builder::new().name("mono-desktop-ipc".into()).spawn(move||{
            runtime.block_on(async move{
                let(mut reader,mut writer)=tokio::io::split(client);
                let mut writing=tokio::spawn(async move{while let Some(value)=rx.recv().await{pipe::write_desktop(&mut writer,&value).await?;}Ok::<(),io::Error>(())});
                loop{tokio::select!{_=&mut writing=>break,frame=pipe::read_desktop::<Server>(&mut reader)=>match frame{
                    Ok(Server::Result{id,result})=>{if let Ok(mut pending)=current.pending.lock(){if let Some(tx)=pending.remove(&id){let _=tx.send(result);}}},
                    Ok(Server::Event{label,event,payload})=>{if event=="mono-native-playback-title"{crate::plugin_host::desktop_remote::tray::update_tray_now_playing_in_background(&app,payload.as_str().unwrap_or_default().into());}else if let Some(label)=label{if let Some(window)=app.get_webview_window(&label){let _=window.emit(&event,payload);}}else{let _=app.emit(&event,payload);}},
                    Ok(Server::ProviderCall{id,plugin_id,service_id,method,consumer_id,params})=>{
                        let app=app.clone();let out=current.out.clone();
                        tokio::task::spawn_blocking(move||{
                            let result=app.state::<crate::plugins::Registry>().call(&app,&plugin_id,&service_id,&method,&consumer_id,params);
                            let _=out.send(Client::PlatformResult{id,result});
                        });
                    },
                    Ok(Server::PlatformCall{id,method,params})=>{let app=app.clone();let out=current.out.clone();tokio::task::spawn_blocking(move||{let result=crate::platform::call(&app,&method,params);let _=out.send(Client::PlatformResult{id,result});});},
                    _=>break,
                }}}
                writing.abort();current.alive.store(false,Ordering::Release);if let Ok(mut pending)=current.pending.lock(){pending.clear();}
                app.exit(0);
            });
        }).map_err(|e|e.to_string())?;
        Ok(Self{inner})
    }
    fn register_window(&self,label:&str,scope:WindowScope)->Result<(),String>{
        let mut windows=self.inner.windows.lock().map_err(|_|"Native window registry unavailable")?;
        if windows.contains_key(label){return Err("Native window label already registered".into());}
        let window=Window{id:uuid::Uuid::new_v4().to_string(),label:label.into(),scope};
        self.inner.out.send(Client::RegisterWindow{window:window.clone()}).map_err(|_|"Mono Host is unavailable")?;
        windows.insert(label.into(),window);Ok(())
    }
    fn unregister_window(&self,label:&str){
        let Ok(mut windows)=self.inner.windows.lock()else{return;};
        if let Some(window)=windows.remove(label){
            if self.inner.out.send(Client::UnregisterWindow{window}).is_err(){eprintln!("[desktop-window] Host disconnected during native window cleanup");}
        }
    }
    fn window(&self,label:&str)->Option<Window>{self.inner.windows.lock().ok()?.get(label).cloned()}
    pub fn request(&self,window:Window,operation:&str,params:Value)->Reply{
        self.send_request(|id|Client::Request{id,window,operation:operation.into(),params})
    }
    fn send_request(&self,frame:impl FnOnce(String)->Client)->Reply{
        if !self.inner.alive.load(Ordering::Acquire){return Err(failure("Mono host disconnected"));}
        let id=uuid::Uuid::new_v4().to_string();let(tx,rx)=std::sync::mpsc::sync_channel(1);
        {let mut pending=self.inner.pending.lock().map_err(|_|failure("IPC unavailable"))?;if pending.len()>=128{return Err(RemoteError::new(ErrorCode::Conflict,"Desktop request queue is full"));}pending.insert(id.clone(),tx);}
        if self.inner.out.send(frame(id.clone())).is_err(){self.inner.pending.lock().ok().map(|mut p|p.remove(&id));return Err(failure("Mono host busy"));}
        let result=rx.recv_timeout(Duration::from_secs(120)).unwrap_or_else(|_|Err(failure("Mono host request timed out")));self.inner.pending.lock().ok().map(|mut p|p.remove(&id));result
    }
    pub fn notify(&self,event:&str,payload:Value){let _=self.inner.out.send(Client::Notify{event:event.into(),payload});}
    pub fn shutdown(&self){self.notify("shutdown",Value::Null);let deadline=Instant::now()+Duration::from_secs(5);while self.inner.alive.load(Ordering::Acquire)&&Instant::now()<deadline{std::thread::sleep(Duration::from_millis(30));}}
}
pub(crate) fn register_window(app:&tauri::AppHandle,label:&str,scope:WindowScope)->Result<(),String>{
    app.try_state::<Connection>().ok_or("Mono Host unavailable")?.register_window(label,scope)
}
pub(crate) fn unregister_window(app:&tauri::AppHandle,label:&str){
    if let Some(connection)=app.try_state::<Connection>(){connection.unregister_window(label);}
}
pub(crate) fn provider_request(app:&tauri::AppHandle,plugin_id:&str,service:&str,method:&str,params:Value)->Reply{
    let connection=app.try_state::<Connection>().ok_or_else(||failure("Mono host unavailable"))?;
    let request=Request{api_version:API_VERSION,request_id:uuid::Uuid::new_v4().to_string(),method:"services.call".into(),params:json!({"serviceId":service,"method":method,"params":params})};
    connection.send_request(|id|Client::ProviderRequest{id,plugin_id:plugin_id.into(),request})
}
pub(crate) fn provider_event(app:&tauri::AppHandle,plugin_id:&str,service_id:&str,topic:&str,data:Value){
    if let Some(connection)=app.try_state::<Connection>(){let _=connection.inner.out.send(Client::ProviderEvent{plugin_id:plugin_id.into(),service_id:service_id.into(),topic:topic.into(),data});}
}
pub(crate) fn notify(app:&tauri::AppHandle,event:&str,payload:Value){if let Some(ipc)=app.try_state::<Connection>(){ipc.notify(event,payload);}}
pub(crate) fn shutdown(app:&tauri::AppHandle){if let Some(ipc)=app.try_state::<Connection>(){ipc.shutdown();}}
pub(crate) async fn invoke(window:tauri::WebviewWindow,op:&'static str,params:Value)->Reply{let connection=window.try_state::<Connection>().ok_or_else(||failure("Mono host unavailable"))?.inner().clone();let identity=connection.window(window.label()).ok_or_else(||RemoteError::new(ErrorCode::PermissionDenied,"Native window is not registered"))?;tauri::async_runtime::spawn_blocking(move||connection.request(identity,op,params)).await.map_err(|error|RemoteError::new(ErrorCode::Internal,error.to_string()))?}
pub(crate) fn resource(app:&tauri::AppHandle,label:&str,scheme:&str,request:http::Request<Vec<u8>>)->http::Response<Vec<u8>>{
    let response=(||->Option<http::Response<Vec<u8>>>{let connection=app.try_state::<Connection>()?;let headers:serde_json::Map<String,Value>=request.headers().iter().filter_map(|(key,value)|value.to_str().ok().map(|v|(key.to_string(),json!(v)))).collect();let identity=connection.window(label)?;let value=connection.request(identity,"resource",json!({"scheme":scheme,"method":request.method().as_str(),"uri":request.uri().to_string(),"headers":headers})).ok()?;let mut builder=http::Response::builder().status(value["status"].as_u64()? as u16);for (key,value) in value["headers"].as_object()?{builder=builder.header(key,value.as_str()?);}builder.body(STANDARD.decode(value["body"].as_str()?).ok()?).ok()})();response.unwrap_or_else(||http::Response::builder().status(503).body(Vec::new()).unwrap())
}


#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn desktop_ipc_failure_serializes_the_common_service_unavailable_code() {
        let error=failure("Mono host disconnected");
        assert_eq!(error.code,ErrorCode::ServiceUnavailable);
        assert_eq!(error.code.response_code(),9);
        assert_eq!(serde_json::to_value(error).unwrap(),json!({"code":"SERVICE_UNAVAILABLE","message":"Mono host disconnected"}));
    }
}
