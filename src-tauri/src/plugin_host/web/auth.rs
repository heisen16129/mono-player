use crate::models::plugin_host::{ErrorCode,HostError,Result};
use std::{collections::HashMap,sync::{Arc,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
use tokio::sync::mpsc;
use serde_json::Value;

pub(super) const COOKIE:&str="mono_web_session";
pub(super) fn denied()->HostError {HostError::new(ErrorCode::PermissionDenied,"请从 Mono 打开的授权地址连接")}
pub(super) fn id()->String {format!("{}{}",uuid::Uuid::new_v4().simple(),uuid::Uuid::new_v4().simple())}

pub(super) struct Login {pub csrf:String,expires:Instant,admin:bool}
impl Login {
    pub fn authorize_control(&self,operation:&str)->Result<()> {
        if matches!(operation,"bootstrap"|"runtime-log"|"client/admit"|"client/read"|"profile/list"|"profile/read"|"reload/begin"|"reload/commit"|"reload/cancel") && !self.admin {return Err(HostError::new(ErrorCode::PermissionDenied,"Browser session cannot manage the host"));}
        Ok(())
    }
}
pub(super) struct Page {
    pub owner:String,
    pub login:String,
    pub alive:Arc<AtomicBool>,
    pub sender:mpsc::Sender<Value>,
    pub receiver:Option<mpsc::Receiver<Value>>,
    pub connected:bool,
    pub created:Instant,
    pub resources:HashMap<String,String>,
    pub mutation:Arc<std::sync::Mutex<()>>,
}
impl Drop for Page {fn drop(&mut self){self.alive.store(false,Ordering::Release);}}
pub(super) struct Sessions {
    accepting:bool,
    entry:String,
    entry_expires:Instant,
    logins:HashMap<String,Login>,
    pub pages:HashMap<String,Page>,
}
impl Sessions {
    pub fn new()->Self {Self{accepting:true,entry:id(),entry_expires:Instant::now()+Duration::from_secs(300),logins:HashMap::new(),pages:HashMap::new()}}
    pub fn entry(&self)->&str {&self.entry}
    pub fn exchange(&mut self,token:&str)->Result<(String,String)> {
        if !self.accepting {return Err(denied());}
        if token!=self.entry || Instant::now()>self.entry_expires {return Err(denied());}
        if self.logins.len()>=32 {return Err(HostError::new(ErrorCode::Conflict,"Too many browser sessions"));}
        // One launch credential creates one login. Further tabs share its cookie.
        self.entry=id();self.entry_expires=Instant::now();
        let login=id();let csrf=id();
        self.logins.insert(login.clone(),Login{csrf:csrf.clone(),admin:true,expires:Instant::now()+Duration::from_secs(12*3600)});
        Ok((login,csrf))
    }
    pub fn login(&self,cookie:&str)->Result<&Login> {
        if !self.accepting {return Err(denied());}
        self.logins.get(cookie).filter(|login|login.expires>Instant::now()).ok_or_else(denied)
    }
    pub fn open(&mut self,login:&str,csrf:&str)->Result<String> {
        if self.login(login)?.csrf!=csrf {return Err(denied());}
        if self.pages.len()>=32 {return Err(HostError::new(ErrorCode::Conflict,"Too many browser pages"));}
        let owner=id();let(sender,receiver)=mpsc::channel(256);
        self.pages.insert(owner.clone(),Page{owner:owner.clone(),login:login.into(),alive:Arc::new(AtomicBool::new(true)),sender,receiver:Some(receiver),connected:false,created:Instant::now(),resources:HashMap::new(),mutation:Arc::default()});
        Ok(owner)
    }
    pub fn stop(&mut self) {
        self.accepting=false;
        for page in self.pages.values(){page.alive.store(false,Ordering::Release);}
    }
    pub fn page(&self,login:&str,owner:&str)->Result<&Page> {
        self.login(login)?;
        self.pages.get(owner).filter(|page|page.login==login && page.alive.load(Ordering::Acquire)).ok_or_else(denied)
    }
}

















































