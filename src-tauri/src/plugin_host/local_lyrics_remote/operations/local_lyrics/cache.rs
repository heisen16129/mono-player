use crate::{models::{plugin_host::{Result,HostError,ErrorCode},sqlite_domain::Owner,storage_memory::MemorySlot},plugin_host::storage::{domain::Domains,sqlite::Control}};
use serde_json::{Value,json};
use sha2::{Digest,Sha256};

pub(crate) fn resolve(app:&tauri::AppHandle,domains:&Domains,params:&Value,control:&Control)->Result<Value>{
    let request=super::local_request(params)?;
    let artist=request.track.artist.as_ref().map(|artists|artists.join(" / "));
    let version=crate::plugin_host::local_lyrics_remote::lyrics::local_lyrics_cache_key(&request.track.path,Some(&request.track.title),artist.as_deref()).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot inspect local lyrics"))?;
    domains.cached(Owner::Host,MemorySlot::LocalLyrics,json!([params,version,crate::plugin_host::local_lyrics_remote::lyrics::local_format_order(app).map_err(|_|HostError::new(ErrorCode::Internal,"Cannot read lyric priority"))?]),control,||super::resolve_local(app,params))
}
pub(crate) fn parse_cached(domains:&Domains,params:&Value,control:&Control)->Result<Value>{
    let hash=format!("{:x}",Sha256::digest(serde_json::to_vec(params).map_err(|_|HostError::invalid("Invalid lyrics input"))?));
    domains.cached(Owner::Host,MemorySlot::ParsedLyrics,json!(hash),control,||super::parse(params))
}


