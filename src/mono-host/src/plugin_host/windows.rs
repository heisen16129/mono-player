//! Native window ownership and lifecycle. Window roles are assigned only by
//! the authenticated desktop carrier. Plugin IDs are never window identities.
use super::{builtins::BuiltinScope,commands::HostState,lifecycle::Lifecycle};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use mono_ipc_protocol::desktop::{Window,WindowScope};

fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Native window does not own this operation or instance")}
fn state_error()->HostError{HostError::new(ErrorCode::Internal,"Host state unavailable")}

pub fn register(state:&HostState,window:Window)->Result<()>{
    state.lifecycle.lock().map_err(|_|state_error())?.register_window(window)
}
pub fn registered(state:&HostState,window:&Window)->Result<()>{
    if state.lifecycle.lock().map_err(|_|state_error())?.registered_window(window){Ok(())}else{Err(denied())}
}
pub fn bootstrap(state:&HostState,window:&Window,scope:BuiltinScope)->Result<()>{
    registered(state,window)?;
    if matches!((window.scope,scope),(WindowScope::Application,BuiltinScope::Application)|(WindowScope::Desktop,BuiltinScope::Desktop)|(WindowScope::Tray,BuiltinScope::Tray)){Ok(())}else{Err(denied())}
}
pub fn application(state:&HostState,window:&Window)->Result<()>{
    registered(state,window)?;
    if window.scope==WindowScope::Application{Ok(())}else{Err(denied())}
}
fn owns(life:&Lifecycle,window:&Window,plugin_id:&str,instance_id:&str)->Result<()>{
    if !life.registered_window(window){return Err(denied());}
    let item=life.instance(instance_id).ok_or_else(||HostError::new(ErrorCode::PluginDisabled,"Instance is no longer current"))?;
    if !item.host_owned&&item.owner.is_none()&&item.plugin_id==plugin_id&&item.window_id.as_deref()==Some(window.id.as_str()){Ok(())}else{Err(denied())}
}
pub fn page_instance(state:&HostState,window:&Window,plugin_id:&str,instance_id:&str)->Result<()>{
    let life=state.lifecycle.lock().map_err(|_|state_error())?;
    owns(&life,window,plugin_id,instance_id)
}
pub fn handle_destroyed(state:&HostState,window:&Window)->bool{
    let Ok(mut life)=state.lifecycle.lock()else{return false;};
    let removed=life.retire_window(window);
    if removed{if let Ok(mut registry)=state.trusted_ui.lock(){registry.prune(&life);}}
    removed
}
pub fn disconnect(state:&HostState){
    let Ok(mut life)=state.lifecycle.lock()else{return;};
    life.retire_native_windows();
    if let Ok(mut registry)=state.trusted_ui.lock(){registry.prune(&life);}
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;
    fn window(label:&str,scope:WindowScope)->Window{Window{id:uuid::Uuid::new_v4().to_string(),label:label.into(),scope}}
    #[test]
    fn same_plugin_instances_are_isolated_by_registered_native_window_generation(){
        let mut life=Lifecycle::default();let main=window("custom-main",WindowScope::Application);let tray=window("custom-panel",WindowScope::Tray);
        life.register_window(main.clone()).unwrap();life.register_window(tray.clone()).unwrap();
        let revision="a".repeat(64);let main_instance=life.start_window("org.test.shared",&revision,BTreeSet::new(),&main.id).unwrap();
        let tray_instance=life.start_window("org.test.shared",&revision,BTreeSet::new(),&tray.id).unwrap();
        let background=life.start_background("org.test.shared",&revision,BTreeSet::new()).unwrap();
        let browser=life.start_for_owner("org.test.shared",&revision,BTreeSet::new(),"browser",false,false).unwrap();
        assert!(owns(&life,&main,&main_instance.plugin_id,&main_instance.instance_id).is_ok());
        assert!(owns(&life,&main,&tray_instance.plugin_id,&tray_instance.instance_id).is_err());
        assert!(owns(&life,&main,&background.plugin_id,&background.instance_id).is_err());
        assert!(owns(&life,&main,&browser.plugin_id,&browser.instance_id).is_err());
        assert!(life.retire_window(&tray));
        assert!(life.instance(&tray_instance.instance_id).is_none());
        assert!(!tray_instance.event_lease.load(std::sync::atomic::Ordering::Acquire));
        let reopened=window("custom-panel",WindowScope::Tray);life.register_window(reopened.clone()).unwrap();
        let fresh=life.start_window("org.test.shared",&revision,BTreeSet::new(),&reopened.id).unwrap();
        assert!(!life.retire_window(&tray));
        assert!(owns(&life,&reopened,&fresh.plugin_id,&fresh.instance_id).is_ok());
        life.retire_native_windows();
        assert!(life.instance(&main_instance.instance_id).is_none());
        assert!(life.instance(&fresh.instance_id).is_none());
        assert!(life.instance(&background.instance_id).is_some());
        assert!(life.instance(&browser.instance_id).is_some());
    }
}
