use crate::models::plugin_host::{ErrorCode, HostError, Request, Result};
use serde_json::Value;
pub mod sources;
pub mod sources_cover_resolve;
pub mod sources_lyrics;
pub mod sources_music;
pub mod sources_qualities;
pub mod sources_search;
pub mod sources_standard;

pub fn dispatch(app:&crate::context::HostContext,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let result=match request.method.as_str(){
        "sources.providers"=>crate::plugin_host::sources_remote::operations::sources::dispatch(app,request,context),
        "sources.music.resolve"=>crate::plugin_host::sources_remote::operations::sources_music::dispatch(app,request,context),
        "sources.qualities"=>crate::plugin_host::sources_remote::operations::sources_qualities::dispatch(app,request,context),
        "sources.lyrics"=>crate::plugin_host::sources_remote::operations::sources_lyrics::dispatch(app,request,context),
        "sources.search"=>crate::plugin_host::sources_remote::operations::sources_search::dispatch(app,request,context),
        "sources.covers.resolve"=>crate::plugin_host::sources_remote::operations::sources_cover_resolve::dispatch(app,request,context),
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown source method")),
    };
    context.check()?;result
}
