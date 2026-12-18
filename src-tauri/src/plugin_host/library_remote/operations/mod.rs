use crate::models::plugin_host::{Request, Result};
use serde_json::Value;
pub(crate) mod collections;
pub(crate) mod library;
pub(crate) mod library_directories;
pub(crate) mod library_reads;
pub(crate) mod library_requests;
pub(crate) mod library_scan;
mod library_picker;
mod delete_local_track;

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let result=if request.method=="library.scan.pick"{library_picker::dispatch(app,request,context)}
        else if request.method=="library.tracks.deleteLocal"{delete_local_track::dispatch(app,request,context)}
        else if request.method.starts_with("library.directories."){crate::plugin_host::library_remote::operations::library_directories::dispatch(app,request,context)}
        else if request.method.starts_with("library.scan."){crate::plugin_host::library_remote::operations::library_scan::dispatch(app,request,context)}
        else {crate::plugin_host::library_remote::operations::library_requests::dispatch_remote(app,request,context)};
    context.check()?;result
}
