use crate::{
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{commands::HostState, gateway::Binding, remote::{client as remote_client, consumer}, requests::Deadline},
};
use serde_json::Value;
use std::{sync::Arc, time::Duration};
use crate::context::HostContext;

pub(super) fn dispatch(app: &HostContext, request: &Request) -> Result<Value> {
    let state = app.state::<HostState>();
    // Resolve the fixed local identity and prepare the Remote request under the
    // same lifecycle guard. Releasing and immediately trying to reacquire it
    // races playback events and can reject an otherwise authorized request.
    // The common gateway releases this guard before executing the service.
    let deadline = Deadline::after(Duration::from_secs(30));
    let life = state.lifecycle.lock().map_err(|_| HostError::new(ErrorCode::ServiceUnavailable, "Local client lifecycle unavailable"))?;
    deadline.check()?;
    let instance = life.snapshot().into_iter().find(|item| item.plugin_id == "mono.cli")
        .ok_or_else(|| HostError::new(ErrorCode::PermissionDenied, "Local client identity unavailable"))?;
    let binding = Binding { plugin_id: instance.plugin_id, instance_id: instance.instance_id, revision: instance.revision };
    remote_client::dispatch_with_lifecycle(&state, &binding, "remote", request,
        deadline, Arc::new(|_| {}), life, |db, life| {
            if consumer::builtin_module(db, life, &binding)?.as_deref() != Some("remote") {
                return Err(HostError::new(ErrorCode::PermissionDenied, "Invalid local client identity"));
            }
            Ok(())
        })
}
