use crate::models::plugin_host::{Request, Result};
use serde_json::Value;
pub(crate) mod collections;
pub(crate) mod library;
pub(crate) mod library_directories;
pub(crate) mod library_reads;
pub(crate) mod library_requests;
pub(crate) mod library_scan;
mod delete_local_track;
pub(crate) mod collection_play;

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let result=if matches!(request.method.as_str(),"library.play"|"library.favorites.play"|"library.playlist.play"){collection_play::dispatch(app,request,context)}
        else if request.method=="library.tracks.deleteLocal"{delete_local_track::dispatch(app,request,context)}
        else if request.method.starts_with("library.directories."){crate::plugin_host::library_remote::operations::library_directories::dispatch(app,request,context)}
        else if request.method.starts_with("library.scan."){crate::plugin_host::library_remote::operations::library_scan::dispatch(app,request,context)}
        else {crate::plugin_host::library_remote::operations::library_requests::dispatch_remote(app,request,context)};
    context.check()?;result
}
