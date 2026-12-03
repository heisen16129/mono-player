use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde::Deserialize;
use serde_json::Value;
mod cache;
pub(crate) use cache::parse_cached;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LocalLyricsRequest {
    track: LocalTrack,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LocalTrack {
    path: String,
    title: String,
    artist: Option<Vec<String>>,
}

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&crate::models::plugin_host::Request,context:&crate::plugin_host::remote::native::CallContext<'_>) -> Result<Value> {
    use tauri::Manager;
    use crate::plugin_host::{commands::HostState,requests::authorized_all};
    let host=app.state::<HostState>();
    let binding=&context.access.consumer_binding;
    authorized_all(&host.lifecycle,binding,&["services.call","lyrics.local.read"],||context.check())?;
    let domains=app.state::<crate::plugin_host::storage::domain::Domains>();
    let control=crate::plugin_host::storage::sqlite::Control::from_remote(context);
    let value=if request.method=="lyrics.parse" { parse_cached(&domains,&request.params,&control)? } else { cache::resolve(app,&domains,&request.params,&control)? };
    authorized_all(&host.lifecycle,binding,&["services.call","lyrics.local.read"],||{context.check()?;Ok(value)})
}

fn local_request(params:&Value)->Result<LocalLyricsRequest>{
    let request: LocalLyricsRequest = serde_json::from_value(params.clone())
        .map_err(|_| HostError::invalid("Invalid local lyrics request"))?;
    if request.track.path.is_empty()
        || request.track.path.len() > 32768
        || request.track.title.len() > 4096
        || request.track.path.contains('\0')
    {
        return Err(HostError::invalid("Invalid local track reference"));
    }
    Ok(request)
}
fn resolve_local(app:&tauri::AppHandle,params: &Value) -> Result<Value> {
    let request=local_request(params)?;
    let artist = request.track.artist.map(|artists| artists.join(" / "));
    let lyrics = crate::plugin_host::local_lyrics_remote::lyrics::read_local_lyrics_bundle_for_track(
        app,
        &request.track.path,
        Some(&request.track.title),
        artist.as_deref(),
    )
    .map_err(|_| HostError::new(ErrorCode::Internal, "Cannot resolve local lyrics"))?;
    serde_json::to_value(lyrics)
        .map_err(|_| HostError::new(ErrorCode::Internal, "Cannot encode local lyrics"))
}



pub(crate) fn parse(params:&Value)->Result<Value>{
    let input=serde_json::from_value(params.clone()).map_err(|_|HostError::invalid("Invalid lyrics input"))?;
    let result=crate::plugin_host::local_lyrics_remote::lyrics::resolve_lyrics_source(input);
    if result.code!=1{return Err(HostError::new(ErrorCode::Internal,result.message));}
    serde_json::to_value(result.data).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode lyrics"))
}
