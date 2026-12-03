use crate::models::plugin_host::{ErrorCode, HostError, Request, Result};
use serde_json::Value;
pub(crate) mod local_lyrics;

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    if request.method!="lyrics.local.resolve" && request.method!="lyrics.parse"{return Err(HostError::new(ErrorCode::NotFound,"Unknown local lyrics method"));}
    crate::plugin_host::local_lyrics_remote::operations::local_lyrics::dispatch(app,request,context)
}
