use crate::models::plugin_host::{ErrorCode, HostError, Request, Result};
use serde_json::Value;
pub(crate) mod downloads;
pub(crate) mod downloads_control;
pub(crate) mod downloads_cover;
pub(crate) mod downloads_delete;
pub(crate) mod downloads_enqueue;
mod downloads_queue;
pub(crate) mod downloads_lyrics;
pub(crate) mod downloads_play;
pub(crate) mod downloads_records;
pub(crate) mod downloads_retry;
pub(crate) mod downloads_reveal;

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let result=match request.method.as_str(){
        "downloads.play"=>downloads_play::dispatch(app,request,context),
        "downloads.snapshot"|"downloads.statuses"=>crate::plugin_host::downloads_remote::operations::downloads::dispatch(app,request,context),
        "downloads.pause"=>crate::plugin_host::downloads_remote::operations::downloads_control::dispatch(app,request,context),
        "downloads.resume"|"downloads.retry"=>crate::plugin_host::downloads_remote::operations::downloads_retry::dispatch(app,request,context),
        "downloads.records.clear"=>crate::plugin_host::downloads_remote::operations::downloads_records::dispatch(app,request,context),
        "downloads.reveal"=>crate::plugin_host::downloads_remote::operations::downloads_reveal::dispatch(app,request,context),
        "downloads.files.delete"=>crate::plugin_host::downloads_remote::operations::downloads_delete::dispatch(app,request,context),
        "downloads.lyrics.save"=>crate::plugin_host::downloads_remote::operations::downloads_lyrics::dispatch(app,request,context),
        "downloads.covers.save"=>crate::plugin_host::downloads_remote::operations::downloads_cover::dispatch(app,request,context),
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown download method")),
    };
    context.check()?;result
}
