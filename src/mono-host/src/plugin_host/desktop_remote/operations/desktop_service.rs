//! Shared desktop lyric presentation data; native windows and tray are Desktop providers.
use crate::{models::plugin_host::{ErrorCode,HostError,Request,Result},plugin_host::{commands::HostState,remote::native::CallContext}};
use serde_json::Value;
pub(crate) fn dispatch(app:&crate::context::HostContext,request:&Request,context:&CallContext<'_>)->Result<Value>{
    context.check()?;
    let host=app.state::<HostState>();let binding=&context.access.consumer_binding;
    let result=match request.method.as_str(){
        "desktop.lyrics.parse"=>crate::plugin_host::local_lyrics_remote::operations::local_lyrics::parse_cached(&app.state::<crate::plugin_host::storage::domain::Domains>(),&request.params,&crate::plugin_host::storage::sqlite::Control::from_remote(context)),
        "desktop.presentation.content"|"desktop.presentation.clock"|"desktop.lyrics.publish"=>super::desktop_publish::dispatch(app,request,context),
        "desktop.presentation.read"=>crate::plugin_host::desktop_presentation::dispatch_checked(&host.lifecycle,binding,request,context.deadline,||context.check()),
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown lyric presentation method")),
    };
    context.check()?;result
}
