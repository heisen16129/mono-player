//! Desktop owns the tray popup and main-window navigation operations.
use super::{Service,Method};
use crate::{wire_types::{ErrorCode,HostError,Result},plugin_host::desktop_remote::tray};
use serde_json::Value;
use tauri::AppHandle;
pub(crate) const ID:&str="mono.tray-desktop-service";
pub(super) fn register()->Result<Service>{
    let methods:[(&str,Method);3]=[("openMainView",open_main),("takeMainView",take_main),("action",action)];
    Service::new(include_bytes!("package.json"),include_bytes!("remote.json"),methods.into_iter().collect())
}
fn open_main(app:&AppHandle,_:&str,params:Value)->Result<Value>{tray::open_main_view(app,params)?;Ok(Value::Null)}
fn take_main(_:&AppHandle,consumer:&str,_:Value)->Result<Value>{
    if consumer!="mono.ui-layout"{return Err(HostError::new(ErrorCode::PermissionDenied,"Desktop view access denied"));}
    Ok(tray::take_main_view()?)
}
fn action(app:&AppHandle,_:&str,params:Value)->Result<Value>{
    let action=params["action"].as_str().ok_or_else(||HostError::invalid("Missing tray action"))?;
    if !matches!(action,"ready"|"layout"|"dismiss"|"show"|"exit"){return Err(HostError::invalid("Unknown tray action"));}
    tray::popup_action(app,action,params["itemCount"].as_u64())?;Ok(Value::Null)
}
pub(crate) fn main_view_requested(app:&AppHandle){crate::ipc::provider_event(app,ID,ID,"mainViewRequested",Value::Null);}
