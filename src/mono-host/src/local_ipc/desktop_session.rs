//! Server-side adapter for the authenticated Desktop connection.
use crate::{context::{HostContext,Platform},models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{self as host,commands::HostState,host_operations::{Caller,Transition}}};
use mono_ipc_protocol::{desktop::{Client,Server,VERSION,Window,WindowScope,ProviderRegistration},pipe,RemoteError};
use serde_json::{json,Value};
use std::{collections::HashMap,io,sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},time::Duration,os::windows::io::AsRawHandle};
use tokio::{net::windows::named_pipe::NamedPipeServer,sync::mpsc};
use base64::{engine::general_purpose::STANDARD,Engine};
type Pending=HashMap<String,std::sync::mpsc::SyncSender<std::result::Result<Value,RemoteError>>>;
struct Bridge{out:mpsc::Sender<Server>,pending:Mutex<Pending>,alive:Arc<AtomicBool>}
fn unavailable(message:impl Into<String>)->HostError { HostError::new(ErrorCode::ServiceUnavailable,message) }
impl Bridge {
    fn send_call(&self,timeout:Duration,frame:impl FnOnce(String)->Server)->Result<Value>{
        if !self.connected(){return Err(unavailable("Desktop disconnected"));}
        let id=uuid::Uuid::new_v4().to_string();let(tx,rx)=std::sync::mpsc::sync_channel(1);
        {let mut pending=self.pending.lock().map_err(|_|unavailable("Desktop pending unavailable"))?;if pending.len()>=64{return Err(unavailable("Desktop platform busy"));}pending.insert(id.clone(),tx);}
        if self.out.try_send(frame(id.clone())).is_err(){self.pending.lock().ok().map(|mut p|p.remove(&id));return Err(unavailable("Desktop platform busy"));}
        let result=rx.recv_timeout(timeout).map_err(|error|unavailable(match error{std::sync::mpsc::RecvTimeoutError::Timeout=>"Desktop platform request timed out",std::sync::mpsc::RecvTimeoutError::Disconnected=>"Desktop disconnected"})).and_then(|result|result);
        self.pending.lock().ok().map(|mut p|p.remove(&id));result
    }
    fn provider_call(&self,plugin:&str,service:&str,method:&str,consumer:&str,params:Value)->Result<Value>{
        self.send_call(Duration::from_secs(30),|id|Server::ProviderCall{id,plugin_id:plugin.into(),service_id:service.into(),method:method.into(),consumer_id:consumer.into(),params})
    }
}
impl Platform for Bridge{
    fn call(&self,method:&str,params:Value)->Result<Value>{
        self.send_call(Duration::from_secs(if method=="file.select"{600}else{30}),|id|Server::PlatformCall{id,method:method.into(),params})
    }
    fn event(&self,event:&str,payload:Value){let _=self.out.try_send(Server::Event{label:None,event:event.into(),payload});}
    fn connected(&self)->bool{self.alive.load(Ordering::Acquire)}
}
fn trusted_peer(server:&NamedPipeServer)->bool{
    use windows_sys::Win32::{System::{Pipes::GetNamedPipeClientProcessId,Threading::{OpenProcess,QueryFullProcessImageNameW,PROCESS_QUERY_LIMITED_INFORMATION}},Foundation::CloseHandle};
    let mut pid=0;unsafe{if GetNamedPipeClientProcessId(server.as_raw_handle().cast(),&mut pid)==0||pid==0{return false;}}
    let actual=unsafe{let process=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,0,pid);if process.is_null(){return false;}let mut path=vec![0u16;32768];let mut len=path.len() as u32;let ok=QueryFullProcessImageNameW(process,0,path.as_mut_ptr(),&mut len);CloseHandle(process);if ok==0{return false;}std::path::PathBuf::from(String::from_utf16_lossy(&path[..len as usize]))};
    let Ok(exe)=std::env::current_exe() else{return false};let Some(parent)=exe.parent() else{return false};let expected=parent.join("mono-player.exe");
    actual.canonicalize().ok().zip(expected.canonicalize().ok()).is_some_and(|(a,b)|a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy()))
}
pub async fn serve(app:HostContext,mut server:NamedPipeServer,version:u32,providers:Vec<ProviderRegistration>)->io::Result<()>{
    if version!=VERSION||!trusted_peer(&server){return Err(io::Error::new(io::ErrorKind::PermissionDenied,"Desktop identity denied"));}
    // A replacement cannot register while the previous session is retiring.
    static SESSION:tokio::sync::Mutex<()>=tokio::sync::Mutex::const_new(());
    let _session=SESSION.try_lock().map_err(|_|io::Error::new(io::ErrorKind::AlreadyExists,"Desktop already connected"))?;
    let (out,mut rx)=mpsc::channel::<Server>(256);let alive=Arc::new(AtomicBool::new(true));let bridge=Arc::new(Bridge{out,pending:Mutex::default(),alive:alive.clone()});
    if !app.attach_platform(bridge.clone()){return Err(io::Error::new(io::ErrorKind::AlreadyExists,"Desktop already connected"));}
    let weak=Arc::downgrade(&bridge);
    let bindings=match host::desktop_services::register(&app,&providers,Arc::new(move|plugin,service,method,consumer,params|{
        weak.upgrade().ok_or_else(||unavailable("Desktop disconnected"))?.provider_call(plugin,service,method,consumer,params)
    })){
        Ok(bindings)=>Arc::new(bindings),
        Err(error)=>{alive.store(false,Ordering::Release);app.detach_platform(&bridge);return Err(io::Error::other(error));}
    };
    if let Err(error)=pipe::write(&mut server,&Server::Connected{version:VERSION}).await{
        alive.store(false,Ordering::Release);host::desktop_services::retire(&app,&bindings);app.detach_platform(&bridge);return Err(error);
    }
    let (mut reader,mut writer)=tokio::io::split(server);let mut writing=tokio::spawn(async move{while let Some(frame)=rx.recv().await{pipe::write_desktop(&mut writer,&frame).await?;}Ok::<(),io::Error>(())});
    let requests=Arc::new(tokio::sync::Semaphore::new(96));let provider_requests=Arc::new(tokio::sync::Semaphore::new(32));let mutation=Arc::new(Mutex::new(()));
    loop{
        tokio::select!{
            _=app.wait_for_exit()=>break,
            _=&mut writing=>break,
            value=pipe::read_desktop::<Client>(&mut reader)=>match value{
                Ok(Client::PlatformResult{id,result})=>{if let Ok(mut p)=bridge.pending.lock(){if let Some(tx)=p.remove(&id){let _=tx.send(result);}}},
                Ok(Client::ProviderEvent{plugin_id,service_id,topic,data})=>{
                    if let Err(error)=host::desktop_services::emit(&app,&bindings,&plugin_id,&service_id,&topic,&data){eprintln!("[desktop-provider] event denied: {}",error.message);}
                },
                Ok(Client::ProviderRequest{id,plugin_id,request})=>{
                    let Ok(permit)=provider_requests.clone().try_acquire_owned()else{let _=bridge.out.try_send(Server::Result{id,result:Err(HostError::new(ErrorCode::Conflict,"Desktop provider request limit"))});continue;};
                    let app=app.clone();let bindings=bindings.clone();let out=bridge.out.clone();
                    tokio::spawn(async move{let _permit=permit;
                        let result=crate::runtime::spawn_blocking(move||host::desktop_services::request(&app,&bindings,&plugin_id,&request)).await.unwrap_or_else(|_|Err(HostError::new(ErrorCode::Internal,"Desktop provider request failed")));
                        let _=out.send(Server::Result{id,result}).await;
                    });
                },
                Ok(Client::Notify{event,payload})=>notify(&app,&event,&payload),
                Ok(Client::RegisterWindow{window})=>{if let Err(error)=host::windows::register(&app.state::<HostState>(),window){eprintln!("[desktop-window] registration denied: {}",error.message);}},
                Ok(Client::UnregisterWindow{window})=>destroyed(&app,&window),
                Ok(Client::Request{id,window,operation,params})=>{
                    let Ok(permit)=requests.clone().try_acquire_owned()else{let _=bridge.out.try_send(Server::Result{id,result:Err(HostError::new(ErrorCode::Conflict,"Desktop request limit"))});continue;};
                    let app=app.clone();let bridge=bridge.clone();let mutation=mutation.clone();
                    tokio::spawn(async move{let _permit=permit;let event_label=window.label.clone();let event_id=params["instanceId"].as_str().unwrap_or("").to_owned();let events=bridge.out.clone();let caller=Caller::Desktop{app:app.clone(),window:window.clone(),sink:Arc::new(move|value|{let _=events.try_send(Server::Event{label:Some(event_label.clone()),event:format!("mono-remote-{event_id}"),payload:value});}),alive:bridge.alive.clone()};
                        let result=execute(&app,caller,&window,&operation,params,mutation).await;let _=bridge.out.send(Server::Result{id,result}).await;});
                },
                _=>break,
            }
        }
    }
    alive.store(false,Ordering::Release);if let Ok(mut pending)=bridge.pending.lock(){pending.clear();}writing.abort();
    // Revoke desktop page instances, never the running host services or browser instances.
    if let Some(state)=app.try_state::<HostState>(){host::windows::disconnect(&state);}
    host::desktop_services::retire(&app,&bindings);
    app.detach_platform(&bridge);
    Ok(())
}
fn destroyed(app:&HostContext,window:&Window){
    if !host::windows::handle_destroyed(&app.state::<HostState>(),window){return;}
    if window.scope==WindowScope::Resource&&window.label.starts_with("wallpaper-web-preview-"){
        host::wallpaper_remote::wallpaper_engine::web_preview::retire(app,&window.label);
    }
}
fn notify(app:&HostContext,event:&str,payload:&Value){match event{
    "wallpaper.changed"=>host::wallpaper_backend::emit_wallpaper(app,payload.as_bool()==Some(true)),
    "shutdown"=>app.exit(0),
    _=>{}
}}
fn text<'a>(params:&'a Value,key:&str)->Result<&'a str>{params[key].as_str().ok_or_else(||HostError::invalid(format!("Missing {key}")))}
fn decode<T:serde::de::DeserializeOwned>(value:Value)->Result<T>{serde_json::from_value(value).map_err(|_|HostError::invalid("Invalid desktop request"))}
async fn execute(app:&HostContext,caller:Caller,window:&Window,operation:&str,params:Value,mutation:Arc<Mutex<()>>)->Result<Value>{
    host::windows::registered(&app.state::<HostState>(),window)?;
    if operation=="request" {
        use crate::api_response::ApiResponse;
        let data=host::requests::dispatch(caller,&app.state::<HostState>(),text(&params,"pluginId")?.into(),text(&params,"instanceId")?.into(),params["request"].clone()).await;
        return Ok(json!(ApiResponse::from_host_result(data)));
    }
    let app=app.clone();let window=window.clone();let operation=operation.to_owned();
    crate::runtime::spawn_blocking(move||{
        // Only lifecycle/profile mutations serialize. Resource reads/cancellation must stay responsive.
        let _guard=if matches!(operation.as_str(),"bootstrap"|"client/admit"|"reload/begin"|"reload/commit"|"reload/cancel"|"profile/save"|"restore") {Some(mutation.lock().map_err(|_|HostError::invalid("Desktop mutation unavailable"))?)}else{None};
        let state=app.state::<HostState>();
        host::windows::registered(&state,&window)?;
        match operation.as_str(){
            "bootstrap"=>{let scope=if params["scope"].is_null(){host::builtins::BuiltinScope::Application}else{decode(params["scope"].clone())?};host::windows::bootstrap(&state,&window,scope)?;let(activations,profile)=host::commands::bootstrap_entries(&app,&state,scope,None,None,Some(&window.id))?;if profile.is_some(){host::third_party_startup::schedule(&app,false);}Ok(json!(activations))},
            "client/admit"=>{host::windows::application(&state,&window)?;Ok(json!(host::trusted_ui_commands::admit(&state,text(&params,"pluginId")?,text(&params,"moduleId")?,text(&params,"packageRevision")?,None,Some(&window.id))?))},
            "client/read"=>{host::windows::application(&state,&window)?;let bytes=host::trusted_ui_commands::read(&state,text(&params,"pluginId")?,text(&params,"instanceId")?,text(&params,"packageRevision")?,text(&params,"moduleId")?,text(&params,"name")?,None,Some(&window.id))?;Ok(json!(STANDARD.encode(bytes)))},
            "ready"|"waiting"|"stop"|"stopped"|"cancel"=>{let plugin=text(&params,"pluginId")?;let instance=text(&params,"instanceId")?;caller.authorize(&state,plugin,instance)?;if operation=="cancel"{host::host_operations::cancel(&state,plugin,instance,text(&params,"requestId")?)?;}else{host::host_operations::transition(&caller,&state,plugin,instance,match operation.as_str(){"ready"=>Transition::Ready,"waiting"=>Transition::Waiting,"stop"=>Transition::Stop,_=>Transition::Stopped})?;}Ok(Value::Null)},
            "profile/read"=>{host::windows::application(&state,&window)?;Ok(json!(host::profile::commands::plugin_host_profile_read(&app,state,decode(params["name"].clone())?)?))},
            "profile/save"=>{host::windows::application(&state,&window)?;Ok(json!(host::profile::commands::plugin_host_profile_save(&app,state,text(&params,"content")?.into(),decode(params["name"].clone())?)?))},
            "reload/begin"=>{host::windows::application(&state,&window)?;Ok(json!(host::profile::reload::commands::plugin_host_reload_begin(&app,state,decode(params["instances"].clone())?)?))},
            "reload/commit"=>{host::windows::application(&state,&window)?;Ok(json!(host::profile::reload::commands::plugin_host_reload_commit(&app,state,text(&params,"token")?.into())?))},
            "reload/cancel"=>{host::windows::application(&state,&window)?;host::profile::reload::commands::plugin_host_reload_cancel(&app,state,text(&params,"token")?.into())?;Ok(Value::Null)},
            "restore"=>{host::windows::application(&state,&window)?;host::host_operations::restore(&app)?;Ok(Value::Null)},
            "resource"=>resource(&app,&window,&params),
            _=>Err(HostError::new(ErrorCode::NotFound,"Unknown desktop host operation")),
        }
    }).await.map_err(|_|HostError::new(ErrorCode::Internal,"Desktop host task failed"))?
}
fn resource(app:&HostContext,window:&Window,params:&Value)->Result<Value>{
    let mut builder=http::Request::builder().method(text(params,"method")?).uri(text(params,"uri")?);
    for (name,value) in params["headers"].as_object().into_iter().flatten(){if let Some(value)=value.as_str(){builder=builder.header(name,value);}}
    let request=builder.body(Vec::new()).map_err(|_|HostError::invalid("Invalid resource request"))?;
    let response=match text(params,"scheme")?{
        "mono-image" if window.scope!=WindowScope::Resource=>host::storage_files::image_protocol::response(app,window.scope,request),
        "wallpaper-frame" if window.scope==WindowScope::Application=>host::wallpaper_remote::wallpaper_engine::frame_response(app,request),
        "wallpaper-web" if window.scope==WindowScope::Resource&&window.label.starts_with("wallpaper-web-preview-")=>host::wallpaper_remote::wallpaper_engine::web_preview::response(app,&window.label,request),
        _=>return Err(HostError::new(ErrorCode::PermissionDenied,"Resource scope denied")),
    };
    let headers:serde_json::Map<String,Value>=response.headers().iter().filter_map(|(key,value)|value.to_str().ok().map(|v|(key.to_string(),json!(v)))).collect();
    Ok(json!({"status":response.status().as_u16(),"headers":headers,"body":STANDARD.encode(response.body())}))
}

#[cfg(test)]
mod platform_error_tests {
    use super::*;
    #[test]
    fn desktop_platform_bridge_keeps_code_message_and_details(){
        let (out,mut requests)=mpsc::channel(1);
        let bridge=Arc::new(Bridge{out,pending:Mutex::default(),alive:Arc::new(AtomicBool::new(true))});
        let caller=bridge.clone();
        let call=std::thread::spawn(move||caller.call("wallpaperMode.change",Value::Null));
        let Server::PlatformCall{id,..}=requests.blocking_recv().unwrap() else{panic!("Expected platform call")};
        let received:Client=serde_json::from_value(json!({"kind":"platformResult","id":id,"result":{"Err":{"code":"CONFLICT","message":"Wallpaper already active","details":{"owner":"fixture"}}}})).unwrap();
        let Client::PlatformResult{id,result}=received else{panic!("Expected platform result")};
        bridge.pending.lock().unwrap().remove(&id).unwrap().send(result).unwrap();
        let error=call.join().unwrap().unwrap_err();
        assert_eq!(error.code,ErrorCode::Conflict);assert_eq!(error.code.response_code(),7);
        assert_eq!(error.message,"Wallpaper already active");assert_eq!(error.details,Some(json!({"owner":"fixture"})));
    }
    #[test]
    fn known_platform_codes_keep_unified_api_response_codes(){
        for (code,expected) in [(ErrorCode::Cancelled,2),(ErrorCode::InvalidArgument,3),(ErrorCode::Unsupported,4),
            (ErrorCode::PermissionDenied,5),(ErrorCode::NotFound,6),(ErrorCode::Conflict,7),
            (ErrorCode::PluginDisabled,8),(ErrorCode::ServiceUnavailable,9),(ErrorCode::Internal,10)] {
            let error: HostError = RemoteError::new(code,"fixture");
            assert_eq!(error.code.response_code(),expected);
        }
    }
}
