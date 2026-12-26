//! Common native HTTP server service. Sockets/routes stay with their owning process.
pub mod transport;
pub(crate) mod worker;
mod registry;
use crate::{models::plugin_host::{ErrorCode,HostError,Result,Runtime,RuntimeState},plugin_host::{self as host,gateway::Binding,lifecycle::Lifecycle,remote::{native::{CallContext,Methods},registry::Policies},repository}};
use axum::{Router,response::{IntoResponse,Response},http::StatusCode,extract::{State,Request}};
use tower::ServiceExt;
use serde_json::{json,Value};
use std::{collections::HashMap,sync::{Arc,Mutex,Weak,atomic::{AtomicBool,Ordering}}};
use registry::{Owner,Registry};
use transport::{Scope,Listener};

pub const SERVICE:&str="mono.http-server";
pub type Routes=Arc<Mutex<Option<Router>>>;
struct Native {owner:Owner,key:String,routes:Routes,listener:Listener}
#[derive(Default)]
pub struct Manager{
    registry:Mutex<Registry>,
    native:Mutex<HashMap<String,Native>>,
    stopping:AtomicBool,
}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"HTTP server unavailable")}
impl Manager{
    pub fn start_native(&self,id:&str,leases:Vec<Weak<AtomicBool>>,scope:Scope,port:u16)->std::result::Result<(u16,Routes),String>{
        let mut native=self.native.lock().map_err(|_|"HTTP native listener state unavailable")?;
        if self.stopping.load(Ordering::Acquire){return Err("HTTP server is shutting down".into());}
        if let Some(entry)=native.get(id).filter(|entry|entry.listener.alive()){return Ok((entry.listener.port,entry.routes.clone()));}
        let owner=Owner::Native{id:id.into(),leases};
        let mut registry=self.registry.lock().map_err(|_|"HTTP listener state unavailable")?;
        if let Some(entry)=native.remove(id){let _=registry.release(&entry.owner,&entry.key);}
        let key=registry.reserve(owner.clone(),scope,port).map_err(|error|error.message)?;
        let runtime=crate::runtime::handle();
        let bound=match transport::Bound::bind(scope,port,runtime){
            Ok(bound)=>bound,Err(error)=>{let _=registry.release(&owner,&key);return Err(error);}
        };
        let port=bound.port;
        if let Err(error)=registry.register(&owner,&key,port,std::process::id()){
            let _=registry.release(&owner,&key);return Err(error.message);
        }
        let routes:Routes=Arc::default();let router=Router::new().fallback(dispatch_native).with_state(routes.clone());
        let listener=bound.serve(router,runtime,||{});
        native.insert(id.into(),Native{owner,key,routes:routes.clone(),listener});
        Ok((port,routes))
    }
    /// Generation-scoped retirement prevents an old Web session from stopping
    /// a newly started route set. Other native/isolated listeners are untouched.
    pub fn retire_native(&self,id:&str,routes:&Routes){
        if let Ok(mut native)=self.native.lock(){
            if native.get(id).is_some_and(|entry|Arc::ptr_eq(&entry.routes,routes)){
                if let Some(entry)=native.remove(id){if let Ok(mut registry)=self.registry.lock(){let _=registry.release(&entry.owner,&entry.key);}}
            }
        }
    }
    pub fn port(&self,id:&str)->Option<u16>{self.native.lock().ok()?.get(id).filter(|entry|entry.listener.alive()).map(|entry|entry.listener.port)}
    pub fn stop(&self){
        self.stopping.store(true,Ordering::Release);
        if let Ok(mut native)=self.native.lock(){native.clear();}
        if let Ok(mut registry)=self.registry.lock(){registry.stop();}
    }
}
async fn dispatch_native(State(routes):State<Routes>,request:Request)->Response{
    let Ok(router)=routes.lock().map(|routes|routes.clone())else{return StatusCode::SERVICE_UNAVAILABLE.into_response()};
    let Some(router)=router else{return StatusCode::NOT_FOUND.into_response()};
    router.oneshot(request).await.unwrap_or_else(|error|match error{})
}

pub fn ensure(state:&Arc<host::CoreState>,db:&impl repository::Catalog,life:&mut Lifecycle,registry:&mut host::remote::registry::Registry)->Result<Binding>{
    if let Some(instance)=life.snapshot().into_iter().find(|instance|instance.plugin_id==SERVICE&&instance.host_owned&&instance.state==RuntimeState::Running){
        return Ok(Binding{plugin_id:instance.plugin_id,revision:instance.revision,instance_id:instance.instance_id});
    }
    let weak=Arc::downgrade(state);
    let implementations:Methods=[(SERVICE.into(),["reserveListener","registerListener","releaseListener","listeners"].into_iter().map(|method|{
        let weak=weak.clone();
        let handler:host::remote::native::Method=Arc::new(move|params,context|{
            let state=weak.upgrade().ok_or_else(unavailable)?;
            invoke(&state,method,params,context)
        });(method.into(),handler)
    }).collect())].into();
    let policies:Policies=[(SERVICE.into(),["reserveListener","registerListener","releaseListener","listeners"].into_iter().map(|method|
        (method.into(),vec!["services.call".into(),"runtime.host-js.execute".into()])).collect())].into();
    let contract:Value=serde_json::from_slice(include_bytes!("../../../contracts/src/http-server-remote.json")).expect("compiled HTTP contract");
    host::remote::builtin::mount(db,life,registry,include_bytes!("package.json"),&json!([contract]),&policies,&Policies::new(),implementations)
}
fn invoke(state:&host::CoreState,method:&str,params:Value,context:&CallContext<'_>)->Result<Value>{
    context.check()?;
    let db=state.domains.as_ref().ok_or_else(unavailable)?;
    let package=repository::get(db,&context.access.consumer_binding.plugin_id)?.ok_or_else(unavailable)?;
    if !package.manifest.modules.iter().any(|module|module.id==context.access.consumer_module&&module.runtime==Runtime::HostJs&&module.http==Some(true)){
        return Err(HostError::new(ErrorCode::PermissionDenied,"HTTP listener requires an admitted isolated Host JS HTTP module"));
    }
    let owner=Owner::Worker(context.access.clone());
    let mut registry=state.http.registry.lock().map_err(|_|unavailable())?;
    match method {
        "reserveListener"=>{
            let scope=Scope::parse(params["host"].as_str().unwrap_or_default()).map_err(HostError::invalid)?;
            let port=params["port"].as_u64().and_then(|port|u16::try_from(port).ok()).ok_or_else(||HostError::invalid("Invalid HTTP port"))?;
            Ok(json!({"listenerId":registry.reserve(owner,scope,port)?}))
        }
        "registerListener"=>{
            let key=params["listenerId"].as_str().ok_or_else(||HostError::invalid("Missing listener identifier"))?;
            let port=params["port"].as_u64().and_then(|port|u16::try_from(port).ok()).ok_or_else(||HostError::invalid("Invalid HTTP port"))?;
            let pid=params["pid"].as_u64().and_then(|pid|u32::try_from(pid).ok()).ok_or_else(||HostError::invalid("Invalid HTTP PID"))?;
            registry.register(&owner,key,port,pid)?;Ok(Value::Null)
        }
        "releaseListener"=>{
            registry.release(&owner,params["listenerId"].as_str().ok_or_else(||HostError::invalid("Missing listener identifier"))?)?;Ok(Value::Null)
        }
        "listeners"=>Ok(registry.listeners(&owner)),
        _=>Err(HostError::invalid("Unknown HTTP server operation")),
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use std::time::{Duration,Instant};
    #[test]
    fn native_listener_releases_only_its_generation(){
        let http=Manager::default();let lease=Arc::new(AtomicBool::new(true));let leases=vec![Arc::downgrade(&lease)];
        let (port,first)=http.start_native("fixture",leases.clone(),Scope::Loopback,0).unwrap();
        let (_,second)=http.start_native("another",leases.clone(),Scope::Loopback,0).unwrap();
        let address=std::net::SocketAddr::from(([127,0,0,1],port));
        let client=reqwest::blocking::Client::builder().no_proxy().timeout(Duration::from_secs(2)).build().unwrap();
        assert_eq!(client.get(format!("http://{address}/")).header("Connection","close").send().unwrap().status(),reqwest::StatusCode::NOT_FOUND);
        drop(client);
        http.retire_native("fixture",&first);
        let until=Instant::now()+Duration::from_secs(3);
        while std::net::TcpStream::connect_timeout(&address,Duration::from_millis(100)).is_ok(){
            assert!(Instant::now()<until,"revoked HTTP listener still reachable");std::thread::sleep(Duration::from_millis(20));
        }
        let (_,replacement)=http.start_native("fixture",leases,Scope::Loopback,port).unwrap();
        http.retire_native("fixture",&first);assert_eq!(http.port("fixture"),Some(port));
        assert!(http.port("another").is_some());
        http.retire_native("fixture",&replacement);http.retire_native("another",&second);http.stop();
        assert!(http.start_native("fixture",vec![Arc::downgrade(&lease)],Scope::Loopback,0).is_err());
    }
}
