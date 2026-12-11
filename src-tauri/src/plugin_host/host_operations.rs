//! Authenticated carriers share operations without impersonating a native window.
use super::commands::HostState;
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde_json::Value;
use std::sync::Arc;
use tauri::{Manager, WebviewWindow};

pub(crate) type EventSink = Arc<dyn Fn(Value) + Send + Sync>;

pub(crate) enum Transition { Ready, Waiting, Stop, Stopped }

fn authorize_browser(life:&super::lifecycle::Lifecycle,owner:&str,plugin:&str,instance:&str,alive:bool)->Result<()> {
    if !alive{return Err(HostError::new(ErrorCode::PluginDisabled,"Browser page disconnected"));}
    if life.snapshot().iter().any(|item|item.plugin_id==plugin && item.instance_id==instance && item.owner.as_deref()==Some(owner)) {Ok(())}
    else {Err(HostError::new(ErrorCode::PermissionDenied,"Page does not own this instance"))}
}

pub(crate) fn transition(caller:&Caller,state:&HostState,plugin:&str,instance:&str,operation:Transition)->Result<()> {
    caller.authorize(state,plugin,instance)?;
    let mut life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Host state unavailable"))?;
    match operation {
        Transition::Ready=>{life.authorize(plugin,instance,None)?;life.ready(plugin,instance)?;},
        Transition::Waiting=>{life.authorize(plugin,instance,None)?;life.waiting(plugin,instance)?;},
        Transition::Stop=>{
            if plugin==super::gateway_runtime::ID {return super::gateway_runtime::stop(&mut life,instance);}
            life.request_stop(plugin,instance)?;
        },
        Transition::Stopped=>{
            life.window_stopped(plugin,instance)?;
            state.pages.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Page resources unavailable"))?.release(instance);
            state.trusted_ui.lock().map_err(|_|HostError::new(ErrorCode::Internal,"UI resources unavailable"))?.release(instance);
        },
    }
    drop(life);
    super::runtime_entries::changed(caller.app());
    Ok(())
}

#[derive(Clone)]
pub(crate) enum Caller {
    Desktop(WebviewWindow),
    Browser { app: tauri::AppHandle, owner: String, sink: EventSink, alive:Arc<std::sync::atomic::AtomicBool>, mutation:Arc<std::sync::Mutex<()>> },
}
impl Caller {
    pub(crate) fn app(&self) -> &tauri::AppHandle {
        match self { Self::Desktop(window)=>window.app_handle(), Self::Browser{app,..}=>app }
    }
    pub(crate) fn authorize(&self, state:&HostState, plugin:&str, instance:&str)->Result<()> {
        match self {
            Self::Desktop(window)=>super::windows::page_instance(state,window.label(),plugin,instance),
            Self::Browser{owner,alive,..}=> {
                let life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Host state unavailable"))?;
                authorize_browser(&life,owner,plugin,instance,alive.load(std::sync::atomic::Ordering::Acquire))
            },
        }
    }
    pub(crate) fn event_sink(&self, instance:&str)->EventSink {
        match self {
            Self::Browser{sink,..}=>sink.clone(),
            Self::Desktop(window)=> {
                let target=window.clone();let channel=format!("mono-remote-{instance}");
                Arc::new(move|frame|{use tauri::Emitter;let _=target.emit(&channel,frame);})
            },
        }
    }
}























pub(crate) fn restore(app:&tauri::AppHandle)->Result<()> {
    let state=app.state::<HostState>();
    let mut active_profile=state.active_profile.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Profile state is unavailable"))?;
    active_profile.pending=None;
    let storage = state
        .catalog
        .lock()
        .map_err(|_| HostError::new(ErrorCode::Internal, "Host storage is unavailable"))?;
    let storage = storage.as_ref().ok_or_else(|| {
        HostError::new(
            ErrorCode::ServiceUnavailable,
            "Plugin storage requires recovery",
        )
    })?;
    let root = crate::paths::data(app.path()).map_err(|_|HostError::new(ErrorCode::Internal,"Application data directory unavailable"))?;
    active_profile.recover(&super::profile::ProfileCatalog::new(root))?;
    super::repository::restore_builtin_configuration(storage)
}

pub(crate) fn cancel(state:&HostState,plugin_id:&str,instance_id:&str,request_id:&str)->Result<()> {
    if request_id.is_empty() || request_id.len()>128 || !request_id.bytes().all(|v|v.is_ascii_alphanumeric() || v==b'_' || v==b'-') {
        return Err(HostError::invalid("Invalid request identifier"));
    }
    let storage=state.catalog.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Host storage is unavailable"))?;
    let db=storage.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery"))?;
    let life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Host state is unavailable"))?;
    let instance=life.authorize(&plugin_id,&instance_id,None)?;
    let binding=super::gateway::Binding{plugin_id:plugin_id.into(),instance_id:instance_id.into(),revision:instance.revision.clone()};
    let module=super::remote::requests::consumer_module(&state,db,&life,&binding)?;
    state.remote_calls.cancel_or_remember(&binding,&module,&request_id,instance.lease())?;
    Ok(())
}
