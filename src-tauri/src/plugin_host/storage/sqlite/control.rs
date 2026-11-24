use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::requests::Deadline};
use std::sync::{Arc,atomic::{AtomicBool,Ordering}};

#[derive(Clone)]
pub(crate) struct Control { deadline:Deadline, cancelled:Arc<AtomicBool>, guard:Option<Arc<dyn Fn()->Result<()>+Send+Sync>> }
impl Control {
    pub(crate) fn new(deadline:Deadline)->Self {Self{deadline,cancelled:Arc::new(AtomicBool::new(false)),guard:None}}
    pub(crate) fn checked(deadline:Deadline,check:impl Fn()->Result<()>+Send+Sync+'static)->Self {
        Self{deadline,cancelled:Arc::new(AtomicBool::new(false)),guard:Some(Arc::new(check))}
    }
    pub(crate) fn from_remote(context:&crate::plugin_host::remote::native::CallContext<'_>)->Self {
        let guard=context.guard();
        Self{deadline:context.deadline,cancelled:context.ticket.cancel_flag(),guard:Some(Arc::new(move||guard.check()))}
    }
    pub(crate) fn verify(&self)->Result<()>{self.check(&AtomicBool::new(false))}
    
    pub(super) fn check(&self,closed:&AtomicBool)->Result<()> {
        if closed.load(Ordering::SeqCst){return Err(HostError::new(ErrorCode::ServiceUnavailable,"SQLite provider is closed"));}
        if self.cancelled.load(Ordering::SeqCst){return Err(HostError::new(ErrorCode::Cancelled,"SQLite operation cancelled"));}
        if let Some(guard)=&self.guard {guard()?;}
        self.deadline.check()
    }
}
