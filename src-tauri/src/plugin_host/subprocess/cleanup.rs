//! App-owned maintenance survives the subprocess provider generation.
use super::service::{Service,fault};
use std::{sync::atomic::Ordering,thread,time::{Duration,Instant}};

impl Service {
    pub(crate) fn tick(self:&std::sync::Arc<Self>) {
        let slots:Vec<_>=self.state.lock().unwrap().slots.iter().map(|(id,slot)|(id.clone(),slot.clone())).collect();
        let now=Instant::now();
        for (id,slot) in &slots {
            let result=slot.result.lock().unwrap().clone();
            if let Some(Ok(session))=result {
                if !(slot.alive)(){session.schedule_terminate(Duration::from_millis(100));}
                if !self.restart_tick(id,slot,&session) && session.complete(){let _=self.state.lock().unwrap().ledger.completed(&slot.owner,id,now);}
            }
        }
        let mut state=self.state.lock().unwrap();state.ledger.expire(now);
        for (id,slot) in &slots {
            if state.ledger.released(&slot.owner,id) {
                let mut result=slot.result.lock().unwrap();
                if let Some(Ok(session))=result.as_ref(){let _=session.release();}
                *result=Some(Err(fault("already-released","Process result was released")));
            }
            if !(slot.alive)() {
                let creating=slot.restart.lock().unwrap().as_ref().is_some_and(|plan|plan.creating);
                let finished=!creating && slot.result.lock().unwrap().as_ref().is_some_and(|result|match result {Ok(session)=>session.complete(),Err(_)=>true});
                if finished {
                    state.slots.remove(id);
                    if !state.slots.values().any(|other|other.owner==slot.owner && (other.alive)()){state.ledger.forget_completed_owner(&slot.owner);}
                }
            }
        }
    }
    pub(crate) fn shutdown(&self) {
        self.stopping.store(true,Ordering::Release);
        let slots:Vec<_>=self.state.lock().unwrap().slots.values().cloned().collect();
        for slot in &slots {if let Some(Ok(session))=slot.result.lock().unwrap().as_ref(){session.schedule_terminate(Duration::from_millis(100));}}
        let deadline=Instant::now()+Duration::from_millis(2000);
        while Instant::now()<deadline {
            if slots.iter().all(|slot|!slot.restart.lock().unwrap().as_ref().is_some_and(|plan|plan.creating) && slot.result.lock().unwrap().as_ref().is_some_and(|result|match result {Ok(session)=>session.complete(),Err(_)=>true})){break;}
            thread::sleep(Duration::from_millis(5));
        }
        for slot in &slots {if let Some(Ok(session))=slot.result.lock().unwrap().as_ref(){session.close_scope();}}
    }
}
