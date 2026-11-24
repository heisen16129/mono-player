//! Compiled Rust endpoints share the registry and authorization path with Node.
use super::{access::Access, calls::Ticket, contract::Contract};
use crate::{models::plugin_host::{ErrorCode, HostError, Result}, plugin_host::requests::Deadline};
use serde_json::Value;
use std::{collections::BTreeMap, sync::Arc};

pub(crate) struct CallContext<'a> {
    pub access: &'a Access,
    pub deadline: Deadline,
    pub ticket: &'a Ticket,
}
impl CallContext<'_> {
    pub(crate) fn guard(&self) -> CallGuard {
        CallGuard { access:self.access.clone(), deadline:self.deadline, cancelled:self.ticket.cancel_flag() }
    }
    pub(crate) fn check(&self) -> Result<()> {
        self.access.check()?;
        self.deadline.check()?;
        self.ticket.check()
    }
}

/// An owned check for a queued worker callback; it does not retain the Ticket.
#[derive(Clone)]
pub(crate) struct CallGuard {
    access:Access,
    deadline:Deadline,
    cancelled:Arc<std::sync::atomic::AtomicBool>,
}
impl CallGuard {
    pub(crate) fn check(&self)->Result<()> {
        self.access.check()?;self.deadline.check()?;
        if self.cancelled.load(std::sync::atomic::Ordering::Acquire) {
            return Err(HostError::new(ErrorCode::Cancelled,"Remote call was cancelled"));
        }
        Ok(())
    }
}

pub(crate) type Method = Arc<dyn Fn(Value, &CallContext<'_>) -> Result<Value> + Send + Sync>;
pub(crate) type Methods = BTreeMap<String, BTreeMap<String, Method>>;

pub(crate) struct Endpoint {
    method: Method,
    contract: Contract,
}
impl Endpoint {
    pub(crate) fn new(method: Method, contract: Contract) -> Self { Self { method, contract } }

    pub(crate) fn accepts_input(&self, params: &Value) -> bool { self.contract.input.accepts(params) }

    pub(crate) fn call(&self, params: Value, context: &CallContext<'_>) -> Result<Value> {
        context.check()?;
        if !self.contract.input.accepts(&params) {
            return Err(HostError::invalid(format!("Rust service input does not match its contract: {}.{}", context.access.service, context.access.method)));
        }
        context.ticket.attempted()?;
        // No registry or lifecycle mutex is held while business code executes.
        let result = (self.method)(params, context);
        context.ticket.returned(result.is_ok())?;
        // Revocation always wins, but do not erase a failed operation's partial
        // IO result with a second cancellation/deadline error.
        context.access.check()?;
        let value = result?;
        context.check()?;
        if !self.contract.output.accepts(&value) {
            return Err(HostError::new(ErrorCode::ServiceUnavailable, "Rust service output does not match its contract"));
        }
        Ok(value)
    }
}
