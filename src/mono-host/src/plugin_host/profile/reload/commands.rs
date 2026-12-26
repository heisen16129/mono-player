use super::{Begin,Commit,Expected};
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{commands::HostState,profile::{self,ProfileCatalog}}};
use crate::context::{HostContext as AppHandle,State};
fn unavailable()->HostError {HostError::new(ErrorCode::ServiceUnavailable,"Reload state is unavailable")}
pub fn plugin_host_reload_begin(app:&AppHandle,state:State<'_,HostState>,instances:Vec<Expected>)->Result<Begin> {
    let root=crate::paths::data(app.paths()).map_err(|_|unavailable())?;
    let mut active=state.active_profile.lock().map_err(|_|unavailable())?;
    let catalog=ProfileCatalog::new(root);let files=catalog.files(&active.current(&catalog)?)?;
    let storage=state.catalog.lock().map_err(|_|unavailable())?;let db=storage.as_ref().ok_or_else(unavailable)?;
    let domains=state.domains.as_ref().ok_or_else(unavailable)?;
    let document=files.read_document()?;
    let candidate=profile::resolve(&files,domains,state.packages_root.as_deref(),document)?;
    profile::validate_selection(&candidate,domains)?;
    let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;
    let result=super::begin(&mut active,candidate,db,&mut life,instances)?;
    drop(life);drop(storage);drop(active);
    crate::plugin_host::runtime_entries::changed(app);Ok(result)
}
pub fn plugin_host_reload_commit(app:&AppHandle,state:State<'_,HostState>,token:String)->Result<Commit> {
    let mut active=state.active_profile.lock().map_err(|_|unavailable())?;
    let storage=state.catalog.lock().map_err(|_|unavailable())?;let db=storage.as_ref().ok_or_else(unavailable)?;
    let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;
    let result=super::commit(&mut active,db,&mut life,&token)?;
    drop(life);drop(storage);drop(active);
    crate::plugin_host::runtime_entries::changed(app);Ok(result)
}
pub fn plugin_host_reload_cancel(_app:&AppHandle,state:State<'_,HostState>,token:String)->Result<()> {
    let mut active=state.active_profile.lock().map_err(|_|unavailable())?;
    super::cancel(&mut active,&token);Ok(())
}
