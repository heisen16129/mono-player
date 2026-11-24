//! Admission ledger. Reserve before OS creation; never evict an idempotency key.
use super::spec::{Fault, Result, SpawnRequest};
use std::{collections::BTreeMap, time::{Duration, Instant}};

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct Owner { pub plugin_id:String, pub instance_id:String }
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Admission { New(String), Existing(String) }
#[derive(Debug)]
enum State { Pending, Running, Failed(Fault), Released }
struct Record {
    id:String,
    fingerprint:Vec<u8>,
    state:State,
    active:bool,
    reserved:usize,
    settled:Option<Instant>,
}
#[derive(Default)]
pub(super) struct Registry { records:BTreeMap<(Owner,String),Record> }
fn quota(resource:&'static str) -> Fault { Fault { reason:"quota-exceeded",message:resource } }

impl Registry {
    pub(super) fn released(&self,owner:&Owner,id:&str)->bool {
        self.records.iter().any(|((candidate,_),record)|candidate==owner && record.id==id && matches!(record.state,State::Released))
    }
    pub(super) fn forget_completed_owner(&mut self,owner:&Owner) {
        self.records.retain(|(candidate,_),record|candidate!=owner || record.active);
    }
    pub(super) fn admit(&mut self,owner:&Owner,request:&SpawnRequest,windows:bool) -> Result<Admission> {
        let fingerprint=request.fingerprint(windows)?;
        let key=(owner.clone(),request.request_id.clone());
        if let Some(record)=self.records.get(&key) {
            if record.fingerprint!=fingerprint { return Err(Fault { reason:"request-conflict",message:"Request key already has a different specification" }); }
            return match &record.state {
                State::Released=>Err(Fault { reason:"already-released",message:"Request result was released" }),
                State::Failed(error)=>Err(error.clone()),
                _=>Ok(Admission::Existing(record.id.clone())),
            };
        }
        let owned:Vec<_>=self.records.iter().filter(|((candidate,_),_)|candidate==owner).map(|(_,record)|record).collect();
        if owned.len()>=1024 || self.records.len()>=8192 { return Err(quota("records")); }
        if owned.iter().filter(|record|record.active).count()>=8 || self.records.values().filter(|record|record.active).count()>=32 { return Err(quota("processes")); }
        let reserved=request.spec.stdout.retained_bytes()+request.spec.stderr.retained_bytes();
        let used:usize=self.records.values().map(|record|record.reserved).sum();
        if used+reserved>64*1024*1024 { return Err(quota("output-memory")); }
        let id=uuid::Uuid::new_v4().to_string();
        self.records.insert(key,Record { id:id.clone(),fingerprint,state:State::Pending,active:true,reserved,settled:None });
        Ok(Admission::New(id))
    }
    fn own(&mut self,owner:&Owner,id:&str) -> Result<&mut Record> {
        self.records.iter_mut().find(|((candidate,_),record)|candidate==owner && record.id==id).map(|(_,record)|record)
            .ok_or(Fault { reason:"process-not-found",message:"Unknown process reference" })
    }
    pub(super) fn running(&mut self,owner:&Owner,id:&str) -> Result<()> {
        let record=self.own(owner,id)?;
        if !matches!(record.state,State::Pending) { return Err(Fault { reason:"invalid-spec",message:"Process is not awaiting creation" }); }
        record.state=State::Running;Ok(())
    }
    /// Only call after creation has settled and no late child can remain.
    pub(super) fn failed(&mut self,owner:&Owner,id:&str,error:Fault,now:Instant) -> Result<()> {
        let record=self.own(owner,id)?;
        if !matches!(record.state,State::Pending) { return Err(Fault { reason:"invalid-spec",message:"Process is not awaiting creation" }); }
        record.active=false;record.reserved=0;record.state=State::Failed(error);record.settled=Some(now);Ok(())
    }
    /// The trusted process observer confirms tree exit AND both output EOFs.
    pub(super) fn completed(&mut self,owner:&Owner,id:&str,now:Instant) -> Result<()> {
        let record=self.own(owner,id)?;
        if !matches!(record.state,State::Running) { return Err(Fault { reason:"invalid-spec",message:"Process has no running result" }); }
        record.active=false;if record.settled.is_none() {record.settled=Some(now);}Ok(())
    }
    pub(super) fn release(&mut self,owner:&Owner,id:&str) -> Result<()> {
        let record=self.own(owner,id)?;
        if record.active { return Err(Fault { reason:"tree-not-exited",message:"Cannot release active ownership" }); }
        record.state=State::Released;record.reserved=0;record.settled=None;Ok(())
    }
    pub(super) fn expire(&mut self,now:Instant) {
        for record in self.records.values_mut() {
            if !record.active && record.settled.is_some_and(|at|now.saturating_duration_since(at)>=Duration::from_secs(600)) {
                record.state=State::Released;record.reserved=0;record.settled=None;
            }
        }
    }
}

























































































