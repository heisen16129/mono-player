//! Process-owned native service context. No UI/runtime framework dependency.
use crate::{paths::HostPaths,models::plugin_host::{ErrorCode,HostError,Result as HostResult}};
use std::{any::{Any,TypeId},collections::HashMap,path::PathBuf,sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},ops::Deref,marker::PhantomData};
use serde_json::Value;

pub trait Platform:Send+Sync {
    /// The caller is compiled host code after its Remote authorization check.
    fn call(&self,method:&str,params:Value)->HostResult<Value>;
    fn event(&self,topic:&str,value:Value);
    fn connected(&self)->bool{true}
}
#[derive(Default)]
struct Detached;
impl Platform for Detached {
    fn call(&self,_:&str,_:Value)->HostResult<Value>{Err(HostError::new(ErrorCode::ServiceUnavailable,"Desktop surface is not connected"))}
    fn event(&self,_:&str,_:Value){}
    fn connected(&self)->bool{false}
}
#[derive(Clone)]
pub struct HostContext { inner:Arc<Inner> }
struct Inner {
    paths:HostPaths,
    states:Mutex<HashMap<TypeId,Arc<dyn Any+Send+Sync>>>,
    platform:Mutex<Arc<dyn Platform>>,
    shutdown:AtomicBool,
    exit_code:std::sync::atomic::AtomicI32,
    stopped:tokio::sync::Notify,
}
pub struct State<'a,T>{value:Arc<T>,_scope:PhantomData<&'a HostContext>}
impl<T> Deref for State<'_,T>{type Target=T;fn deref(&self)->&T{&self.value}}
impl<T> State<'_,T>{pub fn inner(&self)->&T{&self.value} pub fn shared(&self)->Arc<T>{self.value.clone()}}
impl HostContext {
    pub fn new(root:PathBuf,default_cache:PathBuf)->Self {
        Self{inner:Arc::new(Inner{paths:HostPaths::new(root,default_cache),states:Mutex::default(),
            platform:Mutex::new(Arc::new(Detached)),shutdown:AtomicBool::new(false),exit_code:std::sync::atomic::AtomicI32::new(0),stopped:tokio::sync::Notify::new()})}
    }
    pub fn paths(&self)->&HostPaths{&self.inner.paths}
    pub fn manage<T:Any+Send+Sync>(&self,state:T)->bool {
        let mut states=self.inner.states.lock().expect("Native state registry unavailable");
        if states.contains_key(&TypeId::of::<T>()){return false;}
        states.insert(TypeId::of::<T>(),Arc::new(state));true
    }
    pub fn replace_state<T:Any+Send+Sync>(&self,value:T){self.inner.states.lock().expect("Native state registry unavailable").insert(TypeId::of::<T>(),Arc::new(value));}
    pub fn try_state<T:Any+Send+Sync>(&self)->Option<State<'_,T>>{
        let value=self.inner.states.lock().ok()?.get(&TypeId::of::<T>())?.clone().downcast::<T>().ok()?;
        Some(State{value,_scope:PhantomData})
    }
    pub fn state<T:Any+Send+Sync>(&self)->State<'_,T>{self.try_state().unwrap_or_else(||panic!("Missing native host state {}",std::any::type_name::<T>()))}
    pub fn attach_platform<P:Platform+'static>(&self,platform:Arc<P>)->bool{let Ok(mut current)=self.inner.platform.lock() else{return false;};if current.connected(){return false;}*current=platform;true}
    pub fn detach_platform<P:Platform+'static>(&self,platform:&Arc<P>){if let Ok(mut current)=self.inner.platform.lock(){let expected:Arc<dyn Platform>=platform.clone();if Arc::ptr_eq(&current,&expected){*current=Arc::new(Detached);}}}
    pub fn set_platform(&self,platform:Arc<dyn Platform>){if let Ok(mut current)=self.inner.platform.lock(){*current=platform;}}
    pub fn has_platform(&self)->bool{self.inner.platform.lock().is_ok_and(|p|p.connected())}
    pub fn platform_call(&self,method:&str,params:Value)->HostResult<Value>{
        let platform=self.inner.platform.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Platform bridge unavailable"))?.clone();
        platform.call(method,params)
    }
    pub fn emit<T:serde::Serialize>(&self,event:&str,payload:T)->Result<(),String>{
        let value=serde_json::to_value(payload).map_err(|e|e.to_string())?;
        let platform=self.inner.platform.lock().map_err(|_|"Platform bridge unavailable")?.clone();
        platform.event(event,value);Ok(())
    }
    pub fn exit(&self,code:i32){self.inner.exit_code.store(code,Ordering::Release);self.inner.shutdown.store(true,Ordering::Release);self.inner.stopped.notify_waiters();}
    pub fn is_exiting(&self)->bool{self.inner.shutdown.load(Ordering::Acquire)}
    pub fn exit_code(&self)->i32{self.inner.exit_code.load(Ordering::Acquire)}
    pub async fn wait_for_exit(&self){
        loop{let notified=self.inner.stopped.notified();tokio::pin!(notified);notified.as_mut().enable();if self.is_exiting(){return;}notified.await;}
    }
}
