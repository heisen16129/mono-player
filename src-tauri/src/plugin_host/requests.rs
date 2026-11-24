use super::{
    commands::HostState,
    gateway::{self, Binding},
    lifecycle::Lifecycle,
};
use crate::models::plugin_host::{ErrorCode, HostError, Request, Result};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::Manager;
use super::host_operations::Caller;
mod config;

pub(crate) type DeferredBackend =
    fn(&tauri::AppHandle, &Binding, &Request, Deadline) -> Result<Value>;
pub(crate) type Pending = Arc<Mutex<BTreeMap<String, u8>>>;

#[derive(Clone, Copy)]
pub(crate) struct Deadline(Instant);
impl Deadline {
    pub(crate) fn limit(self,expires:Instant)->Self{Self(self.0.min(expires))}
    pub(crate) fn after(duration:Duration) -> Self {Self(Instant::now()+duration)}
    pub(crate) fn remaining(self) -> Duration {
        self.0.saturating_duration_since(Instant::now())
    }
    pub(crate) fn check(self) -> Result<()> {
        if Instant::now() >= self.0 {
            Err(deadline_error())
        } else {
            Ok(())
        }
    }
}
fn deadline_error() -> HostError {
    HostError::new(
        ErrorCode::ServiceUnavailable,
        "Service request deadline exceeded",
    )
}

pub(crate) struct Permit {
    pending: Pending,
    instance_id: String,
}
impl Permit {
    pub(crate) fn acquire(pending: &Pending, instance_id: &str) -> Result<Self> {
        let mut counts = pending
            .lock()
            .map_err(|_| HostError::new(ErrorCode::Internal, "Service queue is unavailable"))?;
        let count = counts.entry(instance_id.into()).or_default();
        if *count >= 16 {
            return Err(HostError::new(
                ErrorCode::Conflict,
                "Too many pending service requests",
            ));
        }
        *count += 1;
        Ok(Self {
            pending: Arc::clone(pending),
            instance_id: instance_id.into(),
        })
    }
}
impl Drop for Permit {
    fn drop(&mut self) {
        if let Ok(mut counts) = self.pending.lock() {
            if let Some(count) = counts.get_mut(&self.instance_id) {
                *count -= 1;
                if *count == 0 {
                    counts.remove(&self.instance_id);
                }
            }
        }
    }
}

enum Dispatch {
    Immediate(Value),
    Config(Binding,Request,super::storage::sqlite::Control,Permit,Deadline),
    Remote(super::remote::access::Access,Value,super::remote::delegation::Scope,super::remote::calls::Ticket,Permit,Deadline,Option<String>),
    Deferred(Binding, Request, DeferredBackend, Permit, Deadline),
}

pub(crate) async fn dispatch(
    caller: Caller,
    state: &HostState,
    plugin_id: String,
    instance_id: String,
    request: Value,
) -> Result<Value> {
    match prepare(&caller, state, plugin_id, instance_id, request)? {
        Dispatch::Immediate(value) => Ok(value),
        Dispatch::Config(binding,request,control,permit,deadline)=>{
            let work=tauri::async_runtime::spawn_blocking(move||{let _permit=permit;config::execute(caller.app(),&binding,&request,&control,deadline)});
            finish(work,deadline).await
        },
        Dispatch::Remote(access,params,delegation,ticket,permit,deadline,resource_module)=>{
            let app=caller.app().clone();
            let work=tauri::async_runtime::spawn_blocking(move||{
                let _permit=permit;deadline.check()?;
                match resource_module{Some(module)=>super::remote::invoke::prepare_resource(&app.state::<HostState>(),&access,params,deadline,&ticket,&module),None=>super::remote::invoke::call(&app.state::<HostState>(),&access,params,deadline,&ticket,&delegation)}
            });finish(work,deadline).await
        },
        Dispatch::Deferred(binding, request, backend, permit, deadline) => {
            let app = caller.app().clone();
            let work = tauri::async_runtime::spawn_blocking(move || {
                let _permit = permit;
                deadline.check()?;
                backend(&app, &binding, &request, deadline)
            });
            finish(work, deadline).await
        }
    }
}

async fn finish(
    work: tauri::async_runtime::JoinHandle<Result<Value>>,
    deadline: Deadline,
) -> Result<Value> {
    tokio::time::timeout(deadline.0.saturating_duration_since(Instant::now()), work)
        .await
        .map_err(|_| deadline_error())?
        .map_err(|_| HostError::new(ErrorCode::Internal, "Service task failed"))?
}

fn prepare(
    caller: &Caller,
    state: &HostState,
    plugin_id: String,
    instance_id: String,
    request: Value,
) -> Result<Dispatch> {
    caller.authorize(state,&plugin_id,&instance_id)?;
    if matches!(request["method"].as_str(),Some("config.get"|"config.set")){
        return config::prepare(state,plugin_id,instance_id,request);
    }
    if matches!(request["method"].as_str(),Some("services.operations.status"|"services.operations.read"|"services.operations.list")){
        let lifecycle=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Host state is unavailable"))?;
        let instance=lifecycle.authorize(&plugin_id,&instance_id,None)?;let binding=Binding{plugin_id,instance_id,revision:instance.revision.clone()};
        let raw=serde_json::to_vec(&request).map_err(|_|HostError::invalid("Invalid request"))?;
        return Ok(Dispatch::Immediate(gateway::dispatch_with(&lifecycle,&binding,&raw,|request|if request.method=="services.operations.status"{super::remote::requests::operation_status(state,&lifecycle,&binding,request)}else{super::remote::requests::operation_history(state,&lifecycle,&binding,request)})?));
    }
    let storage = state
        .catalog
        .lock()
        .map_err(|_| HostError::new(ErrorCode::Internal, "Host storage is unavailable"))?;
    let lifecycle = state
        .lifecycle
        .lock()
        .map_err(|_| HostError::new(ErrorCode::Internal, "Host state is unavailable"))?;
    let instance = lifecycle.authorize(&plugin_id, &instance_id, None)?;
    let binding = Binding {
        plugin_id,
        instance_id,
        revision: instance.revision.clone(),
    };
    let raw = serde_json::to_vec(&request).map_err(|_| HostError::invalid("Invalid request"))?;
    let mut deferred = None;
    let mut remote=None;
    let value = gateway::dispatch_with(&lifecycle, &binding, &raw, |request| {
        if matches!(request.method.as_str(),"services.resources.read"|"services.resources.prepare"|"services.resources.release"|"services.resolve"|"services.call"|"services.release"|"services.events.subscribe"|"services.events.activate"|"services.events.ack"|"services.events.unsubscribe"|"services.operations.status"){
            let storage=storage.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery"))?;
            if request.method=="services.events.subscribe" {let module=super::remote::requests::consumer_module(state,storage,&lifecycle,&binding)?;
            state.remote_services.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Event registry unavailable"))?.bind_event_sink(&binding,&module,caller.event_sink(&binding.instance_id));}
            return match super::remote::requests::prepare(state,storage,&lifecycle,&binding,request)?{
                super::remote::requests::Prepared::Immediate(value)=>Ok(value),
                super::remote::requests::Prepared::Call{access,params,delegation,operation_id,module,handle,request_id,resource,durable}=>{remote=Some((access,params,delegation,operation_id,module,handle,request_id,resource,durable));Ok(Value::Null)},
            };
        }
        if request.method.starts_with("library.scan.") || gateway::library_permissions(&request.method).is_some() || request.method=="lyrics.local.resolve" || request.method.starts_with("playback.") || matches!(request.method.as_str(),"library.scan.state"|"downloads.snapshot"|"downloads.pause"|"downloads.resume"|"downloads.retry"|"downloads.covers.save"|"downloads.lyrics.save"|"downloads.files.delete"|"downloads.records.clear"|"downloads.reveal") {
            let backend = state.deferred_backend.ok_or_else(|| {
                HostError::new(
                    ErrorCode::ServiceUnavailable,
                    "Core service is unavailable",
                )
            })?;
            deferred = Some((request.clone(), backend));
            return Ok(Value::Null);
        }
        if matches!(
            request.method.as_str(),
            "storage.domain.get" | "storage.kv.get" | "storage.kv.set" | "storage.kv.delete" | "storage.kv.list" | "storage.kv.changes"
        ) {
            return super::storage::dispatch_native(state.domains.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery"))?,&binding,request,crate::models::sqlite_domain::RecordRuntime::Browser,&super::storage::sqlite::Control::new(Deadline::after(Duration::from_secs(5))),true);
        }
        state.backend.ok_or_else(|| {
            HostError::new(ErrorCode::ServiceUnavailable, "Core service is unavailable")
        })?(caller.app(), request)
    })?;
    drop(lifecycle);drop(storage);
    if let Some((access,params,delegation,operation_id,module,handle,request_id,resource,durable))=remote{let permit=Permit::acquire(&state.deferred_pending,&binding.instance_id)?;let ticket=if durable{state.remote_calls.start_durable(&binding,&module,&request_id,&handle,operation_id.as_deref().ok_or_else(||HostError::invalid("Durable operation identifier is missing"))?,&access)?}else{state.remote_calls.start_operation(&binding,&module,&request_id,&handle,operation_id.as_deref())?};return Ok(Dispatch::Remote(access,params,delegation,ticket,permit,Deadline::after(Duration::from_secs(30)),if resource{Some(module)}else{None}));}
    Ok(match deferred {
        Some((request, backend)) => {
            let permit = Permit::acquire(&state.deferred_pending, &binding.instance_id)?;
            Dispatch::Deferred(
                binding,
                request,
                backend,
                permit,
                Deadline::after(Duration::from_secs(30)),
            )
        }
        None => Dispatch::Immediate(value),
    })
}

// Authorization protects only a bounded commit, such as writing a small audio
// command to the pipe. The audio response is awaited outside this lock.
pub(crate) fn authorized<T>(
    lifecycle: &Mutex<Lifecycle>,
    binding: &Binding,
    permission: &str,
    commit: impl FnOnce() -> Result<T>,
) -> Result<T> {
    authorized_all(lifecycle, binding, &[permission], commit)
}

pub(crate) fn authorized_all<T>(
    lifecycle: &Mutex<Lifecycle>,
    binding: &Binding,
    permissions: &[&str],
    commit: impl FnOnce() -> Result<T>,
) -> Result<T> {
    authorized_instance(lifecycle,binding,permissions,|_|commit())
}

pub(crate) fn authorized_instance<T>(lifecycle:&Mutex<Lifecycle>,binding:&Binding,permissions:&[&str],commit:impl FnOnce(&super::lifecycle::Instance)->Result<T>)->Result<T> {
    let lifecycle = lifecycle
        .lock()
        .map_err(|_| HostError::new(ErrorCode::Internal, "Host state is unavailable"))?;
    let instance = lifecycle.authorize(&binding.plugin_id, &binding.instance_id, None)?;
    if instance.revision != binding.revision {
        return Err(HostError::new(
            ErrorCode::PluginDisabled,
            "Package revision changed",
        ));
    }
    for permission in permissions {
        lifecycle.authorize(&binding.plugin_id, &binding.instance_id, Some(permission))?;
    }
    commit(instance)
}








