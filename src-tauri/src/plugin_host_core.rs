use crate::models::plugin_host::{ErrorCode, HostError, Request, Result};
use serde_json::Value;
mod library;
mod sources;
mod sources_standard;
mod sources_search;
mod sources_qualities;
mod sources_music;
mod sources_lyrics;
mod sources_cover_resolve;
mod desktop_window;
mod desktop_publish;
mod desktop_service;
mod library_requests;
mod library_reads;
mod library_directories;
mod local_lyrics;
mod track_info;
pub(crate) use track_info::dispatch as track_info_remote;
mod library_scan;
mod downloads;
mod downloads_control;
mod downloads_records;
mod downloads_reveal;
mod downloads_retry;
pub(crate) mod downloads_enqueue;
mod downloads_delete;
mod downloads_lyrics;
mod downloads_cover;
mod collections;
mod playback;
pub(crate) use playback::dispatch as audio_output_remote;
mod playback_library;
mod playback_queue;
mod playback_queue_read;
mod playback_transport;
mod playback_session;
mod playback_cache;

pub(crate) fn library_remote(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let result=if request.method.starts_with("library.directories."){library_directories::dispatch(app,request,context)}
        else if request.method.starts_with("library.scan."){library_scan::dispatch(app,request,context)}
        else {library_requests::dispatch_remote(app,request,context)};
    context.check()?;result
}

pub(crate) fn playback_remote(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let result=if request.method=="playback.libraryTrack"{playback_library::dispatch(app,request,context)}
        else if request.method.starts_with("desktop."){desktop_publish::dispatch(app,request,context)}
        else if request.method.starts_with("playback.cache."){playback_cache::dispatch(app,request,context)}
        else if request.method=="playback.session"{playback_session::dispatch(app,request,context)}
        else if matches!(request.method.as_str(),"playback.start"|"playback.next"|"playback.previous"|"playback.resume"|"playback.quality"){playback_transport::dispatch(app,request,context)}
        else if request.method=="playback.queue.read"{playback_queue_read::dispatch(app,request,context)}
        else if request.method.starts_with("playback.queue."){playback_queue::dispatch(app,request,context)}
        else {playback::dispatch(app,request,context)};
    context.check()?;result
}

pub(crate) fn downloads_remote(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let result=match request.method.as_str(){
        "downloads.snapshot"=>downloads::dispatch(app,request,context),
        "downloads.pause"=>downloads_control::dispatch(app,request,context),
        "downloads.resume"|"downloads.retry"=>downloads_retry::dispatch(app,request,context),
        "downloads.records.clear"=>downloads_records::dispatch(app,request,context),
        "downloads.reveal"=>downloads_reveal::dispatch(app,request,context),
        "downloads.files.delete"=>downloads_delete::dispatch(app,request,context),
        "downloads.lyrics.save"=>downloads_lyrics::dispatch(app,request,context),
        "downloads.covers.save"=>downloads_cover::dispatch(app,request,context),
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown download method")),
    };
    context.check()?;result
}

pub(crate) fn sources_remote(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let result=match request.method.as_str(){
        "sources.providers"=>sources::dispatch(app,request,context),
        "sources.music.resolve"=>sources_music::dispatch(app,request,context),
        "sources.qualities"=>sources_qualities::dispatch(app,request,context),
        "sources.lyrics"=>sources_lyrics::dispatch(app,request,context),
        "sources.search"=>sources_search::dispatch(app,request,context),
        "sources.covers.resolve"=>sources_cover_resolve::dispatch(app,request,context),
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown source method")),
    };
    context.check()?;result
}

pub(crate) fn local_lyrics_remote(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    if request.method!="lyrics.local.resolve" && request.method!="lyrics.parse"{return Err(HostError::new(ErrorCode::NotFound,"Unknown local lyrics method"));}
    local_lyrics::dispatch(app,request,context)
}

pub(crate) fn desktop_remote(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    desktop_service::dispatch(app,request,context)
}

pub(crate) fn dispatch_deferred(_app:&tauri::AppHandle,_binding:&crate::plugin_host::gateway::Binding,_request:&Request,_deadline:crate::plugin_host::requests::Deadline) -> Result<Value> {
    Err(HostError::new(ErrorCode::NotFound,"Core business requires explicit Remote access"))
}

pub(crate) fn dispatch(_app: &tauri::AppHandle, _request: &Request) -> Result<Value> {
    Err(HostError::new(ErrorCode::NotFound,"Core method requires deferred dispatch"))
}
