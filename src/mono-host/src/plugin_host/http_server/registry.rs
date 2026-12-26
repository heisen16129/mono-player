//! One authorized reservation per listener-owning module/generation.
use super::transport::Scope;
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{gateway::Binding,remote::access::Access}};
use serde_json::{json,Value};
use std::{collections::HashMap,sync::{Weak,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
#[derive(Clone)]
pub enum Owner {
    Worker(Access),
    Native { id:String, leases:Vec<Weak<AtomicBool>> },
}
impl Owner {
    fn alive(&self)->bool{
        match self{
            Self::Worker(access)=>access.check().is_ok(),
            Self::Native{leases,..}=>!leases.is_empty()&&leases.iter().all(|lease|lease.upgrade().is_some_and(|live|live.load(Ordering::Acquire))),
        }
    }
    fn same(&self,other:&Self)->bool{
        match (self,other) {
            (Self::Worker(a),Self::Worker(b))=>same_binding(&a.consumer_binding,&b.consumer_binding)&&a.consumer_module==b.consumer_module,
            (Self::Native{id:a,..},Self::Native{id:b,..})=>a==b,
            _=>false,
        }
    }
    fn plugin(&self)->&str {match self{Self::Worker(a)=>&a.consumer_binding.plugin_id,Self::Native{id,..}=>id}}
}
fn same_binding(a:&Binding,b:&Binding)->bool{a.plugin_id==b.plugin_id&&a.instance_id==b.instance_id&&a.revision==b.revision}
struct Entry {
    owner:Owner,scope:Scope,requested:u16,bound:Option<(u16,u32)>,expires:Instant,
}
#[derive(Default)]
pub struct Registry {entries:HashMap<String,Entry>,stopping:bool}
impl Registry{
    fn prune(&mut self){let now=Instant::now();self.entries.retain(|_,entry|entry.owner.alive()&&(entry.bound.is_some()||entry.expires>now));}
    pub fn reserve(&mut self,owner:Owner,scope:Scope,port:u16)->Result<String>{
        self.prune();
        if self.stopping||!owner.alive(){return Err(HostError::new(ErrorCode::ServiceUnavailable,"HTTP listener owner unavailable"));}
        if self.entries.len()>=128||self.entries.values().any(|entry|entry.owner.same(&owner)){
            return Err(HostError::new(ErrorCode::Conflict,"This module already owns an HTTP listener"));
        }
        if port!=0&&self.entries.values().any(|entry|entry.bound.map_or(entry.requested,|value|value.0)==port){
            return Err(HostError::new(ErrorCode::Conflict,"HTTP port is already reserved by another Mono listener"));
        }
        let key=uuid::Uuid::new_v4().simple().to_string();
        self.entries.insert(key.clone(),Entry{owner,scope,requested:port,bound:None,expires:Instant::now()+Duration::from_secs(20)});
        Ok(key)
    }
    pub fn register(&mut self,owner:&Owner,key:&str,port:u16,pid:u32)->Result<()> {
        self.prune();
        let entry=self.entries.get(key).filter(|entry|entry.owner.same(owner)).ok_or_else(denied)?;
        if port==0||pid==0||(entry.requested!=0&&port!=entry.requested){
            return Err(HostError::invalid("HTTP listener does not match its reservation"));
        }
        if entry.bound==Some((port,pid)){return Ok(());}
        if entry.bound.is_some()||self.entries.iter().any(|(other,entry)|other!=key&&entry.bound.map_or(entry.requested,|value|value.0)==port){
            return Err(HostError::new(ErrorCode::Conflict,"HTTP port is already registered"));
        }
        self.entries.get_mut(key).expect("validated HTTP reservation").bound=Some((port,pid));Ok(())
    }
    pub fn release(&mut self,owner:&Owner,key:&str)->Result<()> {
        self.prune();
        if self.entries.get(key).is_some_and(|entry|!entry.owner.same(owner)){return Err(denied());}
        self.entries.remove(key);Ok(())
    }
    pub fn listeners(&mut self,owner:&Owner)->Value{
        self.prune();
        json!(self.entries.values().filter(|entry|entry.owner.same(owner)).filter_map(|entry|
            entry.bound.map(|(port,pid)|json!({"owner":entry.owner.plugin(),"host":entry.scope.host(),"port":port,"pid":pid}))
        ).collect::<Vec<_>>())
    }
    pub fn stop(&mut self){self.stopping=true;self.entries.clear();}
}
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"HTTP listener is not owned by this module")}
#[cfg(test)]
mod tests{
    use super::*;
    use std::sync::Arc;
    fn owner(id:&str,live:&Arc<AtomicBool>)->Owner{Owner::Native{id:id.into(),leases:vec![Arc::downgrade(live)]}}
    #[test]
    fn reservations_are_owner_scoped_and_revocation_releases_port(){
        let live=Arc::new(AtomicBool::new(true));let other=Arc::new(AtomicBool::new(true));
        let a=owner("first",&live);let b=owner("second",&other);let mut registry=Registry::default();
        let key=registry.reserve(a.clone(),Scope::Loopback,17843).unwrap();
        assert!(registry.reserve(b.clone(),Scope::Lan,17843).is_err());
        assert!(registry.register(&b,&key,17843,3).is_err());
        assert!(registry.register(&a,&key,17844,3).is_err());
        registry.register(&a,&key,17843,3).unwrap();
        assert_eq!(registry.listeners(&a)[0]["port"],17843);
        assert_eq!(registry.listeners(&b),json!([]));
        assert!(registry.release(&b,&key).is_err());
        live.store(false,Ordering::Release);
        let replacement=registry.reserve(b,Scope::Lan,17843).unwrap();
        assert_ne!(replacement,key);
    }
}
