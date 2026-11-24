use crate::{models::plugin_host::{Result,ErrorCode,HostError,RuntimeState,DesiredState},plugin_host::{lifecycle::Lifecycle,repository,manifest::{self,Trust}}};
use sha2::{Digest,Sha256};
const SOURCES:&[(&str,&[u8])]=&[
    ("mono.web-startup",include_bytes!("startup.manifest.json")),
    ("mono.webserver",include_bytes!("server.manifest.json")),
    ("mono.web-connection",include_bytes!("connection.manifest.json")),
    ("mono.web-runtime",include_bytes!("runtime.manifest.json")),
];
pub(crate) fn is_component(id:&str)->bool {SOURCES.iter().any(|(key,_)|*key==id)}
pub(crate) fn ensure_component(app:&tauri::AppHandle,life:&mut Lifecycle,id:&str)->Result<()> {
    use tauri::Manager;
    if !app.try_state::<super::startup::Config>().is_some_and(|config|config.enabled){return Err(HostError::new(ErrorCode::ServiceUnavailable,"Web startup configuration is unavailable"));}
    if life.snapshot().iter().any(|instance|instance.plugin_id==id && instance.host_owned && instance.state==RuntimeState::Running){return Ok(());}
    Err(HostError::new(ErrorCode::ServiceUnavailable,"Web component is not running; restart the Web host"))
}
fn start_component(db:&impl repository::Catalog,life:&mut Lifecycle,id:&str)->Result<()> {
    if life.snapshot().iter().any(|instance|instance.plugin_id==id && instance.host_owned && instance.state==RuntimeState::Running){return Ok(());}
    let source=SOURCES.iter().find(|(key,_)|*key==id).ok_or_else(||HostError::invalid("Unknown Web component"))?.1;
    if repository::get(db,id)?.is_some_and(|package|package.desired==DesiredState::Disabled){return Err(HostError::new(ErrorCode::PluginDisabled,"Web component is disabled"));}
    let manifest=manifest::parse(source,Trust::Builtin,env!("CARGO_PKG_VERSION"))?;
    let revision=format!("{:x}",Sha256::digest(source));
    db.batch(|transaction|{repository::install(transaction,&manifest,&revision,Trust::Builtin)?;repository::authorize(transaction,id,&revision,&[])})?;
    let instance=life.start_background(id,&revision,Default::default())?;
    if matches!(id,"mono.webserver"|"mono.web-connection"|"mono.web-runtime") {Ok(())} else {life.ready(id,&instance.instance_id)}
}
pub(super) fn mount(app:&tauri::AppHandle)->Result<Vec<std::sync::Weak<std::sync::atomic::AtomicBool>>> {
    use tauri::Manager;
    let state=app.state::<crate::plugin_host::commands::HostState>();
    let catalog=state.catalog.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Catalog unavailable"))?;
    let db=catalog.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Catalog unavailable"))?;
    let mut life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Lifecycle unavailable"))?;
    mount_batch(&mut life,|life,id|start_component(db,life,id))
}
fn mount_batch(life:&mut Lifecycle,mut start:impl FnMut(&mut Lifecycle,&str)->Result<()>)->Result<Vec<std::sync::Weak<std::sync::atomic::AtomicBool>>> {
    let previous:std::collections::HashSet<_>=life.snapshot().into_iter().map(|instance|instance.instance_id).collect();
    for(id,_)in SOURCES {
        if let Err(error)=start(life,id) {
            for instance in reverse_order(life.snapshot().into_iter().filter(|instance|is_component(&instance.plugin_id) && !previous.contains(&instance.instance_id)).collect()) {
                let _=life.request_stop(&instance.plugin_id,&instance.instance_id);
                let _=life.stopped(&instance.plugin_id,&instance.instance_id);
            }
            return Err(error);
        }
    }
    Ok(life.snapshot().into_iter().filter(|instance|is_component(&instance.plugin_id)).map(|instance|instance.lease()).collect())
}

/// Revoke only the exact generation owned by this listener, never its replacement.
pub(super) fn retire(app:&tauri::AppHandle,leases:&[std::sync::Weak<std::sync::atomic::AtomicBool>]) {
    use tauri::Manager;
    let state=app.state::<crate::plugin_host::commands::HostState>();
    if let Ok(mut life)=state.lifecycle.lock() {
        retire_leases(&mut life,leases);
    };
}

fn reverse_order(mut instances:Vec<super::super::lifecycle::Instance>)->Vec<super::super::lifecycle::Instance> {
    instances.sort_by_key(|instance|std::cmp::Reverse(SOURCES.iter().position(|(id,_)|*id==instance.plugin_id).unwrap_or(0)));
    instances
}
fn retire_leases(life:&mut Lifecycle,leases:&[std::sync::Weak<std::sync::atomic::AtomicBool>]) {
    for instance in reverse_order(life.snapshot().into_iter().filter(|instance|is_component(&instance.plugin_id) && leases.iter().any(|lease|lease.ptr_eq(&instance.lease()))).collect()) {
        let _=life.request_stop(&instance.plugin_id,&instance.instance_id);
        let _=life.stopped(&instance.plugin_id,&instance.instance_id);
    }
}
pub(super) fn listening(app:&tauri::AppHandle)->Result<()> {
    registered(app,"mono.webserver")
}
pub(super) fn registered(app:&tauri::AppHandle,id:&str)->Result<()> {
    use tauri::Manager;
    let state=app.state::<crate::plugin_host::commands::HostState>();
    let mut life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Lifecycle unavailable"))?;
    let instance=life.snapshot().into_iter().find(|instance|instance.plugin_id==id && instance.host_owned).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Web listener instance unavailable"))?;
    life.ready(&instance.plugin_id,&instance.instance_id)
}




































pub(super) fn leases_for(app:&tauri::AppHandle,ids:&[&str])->Vec<std::sync::Weak<std::sync::atomic::AtomicBool>> {
    use tauri::Manager;
    let state=app.state::<crate::plugin_host::commands::HostState>();
    state.lifecycle.lock().map(|life|life.snapshot().into_iter().filter(|instance|instance.host_owned && ids.contains(&instance.plugin_id.as_str())).map(|instance|instance.lease()).collect()).unwrap_or_default()
}
