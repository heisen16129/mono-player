use crate::models::plugin_host::{Request, Result};
use serde_json::Value;
pub(crate) mod playback;
pub(crate) mod playback_current;
pub(crate) mod playback_cache;
pub(crate) mod playback_library;
pub(crate) mod playback_queue;
pub(crate) mod playback_queue_read;
pub(crate) mod playback_session;
pub(crate) mod playback_transport;

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let result=if matches!(request.method.as_str(),"playback.current"|"playback.bar"){playback_current::dispatch(app,request,context)}
        else if request.method=="playback.libraryTrack"{crate::plugin_host::playback_remote::operations::playback_library::dispatch(app,request,context)}
        else if request.method.starts_with("desktop."){crate::plugin_host::desktop_remote::operations::desktop_publish::dispatch(app,request,context)}
        else if request.method.starts_with("playback.cache."){crate::plugin_host::playback_remote::operations::playback_cache::dispatch(app,request,context)}
        else if request.method=="playback.session"{crate::plugin_host::playback_remote::operations::playback_session::dispatch(app,request,context)}
        else if matches!(request.method.as_str(),"playback.start"|"playback.play"|"playback.index"|"playback.next"|"playback.previous"|"playback.resume"|"playback.quality"){crate::plugin_host::playback_remote::operations::playback_transport::dispatch(app,request,context)}
        else if request.method=="playback.queue.read"{crate::plugin_host::playback_remote::operations::playback_queue_read::dispatch(app,request,context)}
        else if request.method.starts_with("playback.queue."){crate::plugin_host::playback_remote::operations::playback_queue::dispatch(app,request,context)}
        else {crate::plugin_host::playback_remote::operations::playback::dispatch(app,request,context)};
    context.check()?;result
}
