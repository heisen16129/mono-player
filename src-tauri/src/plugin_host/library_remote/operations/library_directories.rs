
use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,gateway::library_permissions,requests::authorized_all},plugin_host::library_remote::scanner::batch::ScanBatchState};
use serde_json::Value;
use tauri::Manager;
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {paths:Vec<String>}
fn unavailable(error:String)->HostError {HostError::new(ErrorCode::ServiceUnavailable,error)}

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value> {
    let binding=&context.access.consumer_binding;
    let host=app.state::<HostState>();
    let permissions=library_permissions(&request.method).ok_or_else(||HostError::invalid("Unknown directory method"))?;
    authorized_all(&host.lifecycle,binding,permissions,||context.check())?;
    if request.method=="library.directories.read" {
        if request.params.as_object().map(|params|params.len())!=Some(0){return Err(HostError::invalid("Directory reads accept an empty object"));}
        let paths=crate::plugin_host::library_remote::library_directories::read_paths(app).map_err(unavailable)?;
        return authorized_all(&host.lifecycle,binding,permissions,||{context.check()?;Ok(serde_json::json!(paths))});
    }
    let input:Input=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid directory update parameters"))?;
    let remove = request.method == "library.directories.remove";
    let prepared = if remove {
        crate::plugin_host::library_remote::library_directories::prepare_remove(app,input.paths)?
    } else {
        crate::plugin_host::library_remote::library_directories::prepare(app,input.paths).map_err(HostError::invalid)?
    };
    let scans=app.state::<ScanBatchState>();let _idle=scans.idle().map_err(|error|HostError::new(ErrorCode::Conflict,error))?;
    authorized_all(&host.lifecycle,binding,permissions,||context.check())?;
    let (snapshot,removed)=crate::plugin_host::library_remote::repository::library_domain::replace_directories(&app.state::<crate::plugin_host::storage::domain::Domains>(),prepared,&crate::plugin_host::storage::sqlite::Control::from_remote(context))?;
    let queue_update=crate::plugin_host::playback_remote::player::remove_library_queue_sources(app,removed);
    for event in ["changed","favoritesChanged","playlistsChanged","recentChanged"] {let _=crate::plugin_host::service_events::emit_library(app,event);}
    queue_update.map_err(|error|unavailable(format!("Directories committed; queue refresh failed: {error}")))?;
    authorized_all(&host.lifecycle,binding,permissions,||{
        context.check()?;
        if remove { Ok(Value::Null) } else { serde_json::to_value(snapshot).map_err(|_|unavailable("Cannot encode directories".into())) }
    })
}





