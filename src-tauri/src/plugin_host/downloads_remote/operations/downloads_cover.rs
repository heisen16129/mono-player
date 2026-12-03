use crate::{
    plugin_host::downloads_remote::downloads::{cover, DownloadCoverRequest},
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::playback_remote::player::PlayerState,
    plugin_host::{
        commands::HostState,
        requests::authorized_all,
    },
    plugin_host::storage::{domain::{Domains},sqlite::{Control}},
};
use serde_json::Value;
use tauri::Manager;


fn parse_remote(params:&Value)->Result<DownloadCoverRequest>{
    use base64::{Engine,engine::general_purpose::STANDARD};
    let mut params=params.clone();
    let fields=params.as_object_mut().ok_or_else(||HostError::invalid("Invalid cover save request"))?;
    if fields.contains_key("data"){return Err(HostError::invalid("Cover bytes require Remote encoding"));}
    let encoded=fields.remove("dataBase64");
    let mut request:DownloadCoverRequest=serde_json::from_value(params).map_err(|_|HostError::invalid("Invalid cover save request"))?;
    request.data=match encoded{
        None|Some(Value::Null)=>None,
        Some(Value::String(value))=>Some(STANDARD.decode(value).map_err(|_|HostError::invalid("Invalid cover encoding"))?),
        _=>return Err(HostError::invalid("Invalid cover encoding")),
    };
    Ok(request)
}

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let request = parse_remote(&request.params)?;
    let target = cover::local_path(&request).map(str::to_owned);
    let permissions: &[&str] = if target.is_some() {
        &["downloads.covers.write", "downloads.covers.embed"]
    } else {
        &["downloads.covers.write"]
    };
    let id = request.track_id;
    let event_path = request.track_path.clone().unwrap_or_default();
    let associated = request.artwork_url.clone();
    let host = app.state::<HostState>();
    let engine = app.state::<Domains>();
    let player = app.state::<PlayerState>();
    let check = || {
        authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            if let Some(path) = &target {
                if !crate::plugin_host::library_remote::repository::library_domain::matches_track(&engine,crate::models::sqlite_domain::TrackIdentity{id,path:path.clone()},&Control::from_remote(context))? {
                    return Err(HostError::new(ErrorCode::Conflict,"歌曲身份已变化，请刷新后重试"));
                }
            }
            Ok(())
        })
    };
    check()?;
    let files=if target.is_none(){
        let life=host.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"File lifecycle unavailable"))?;
        let registry=host.remote_services.lock().map_err(|_|HostError::new(ErrorCode::Internal,"File registry unavailable"))?;
        Some(crate::plugin_host::storage_files::managed_scope(std::path::PathBuf::from(request.download_dir.trim()),&life,&registry)?)
    }else{None};
    let prepared = cover::prepare(request, deadline.remaining())
        .map_err(|message| HostError::new(ErrorCode::ServiceUnavailable, message))?;
    // This grants one cover save including reconciliation of its actual file
    // effects. It finishes without holding lifecycle authority or a DB lock.
    check()?;
    let result = cover::commit(&engine, &player, prepared, files.as_ref()).map_err(|_| {
        HostError::new(
            ErrorCode::ServiceUnavailable,
            "封面保存未完整完成，请刷新歌曲状态",
        )
    })?;
    if let Some(artwork) = &result.artwork {
        player.publish_track_cover_change(app, id, &event_path, Some(artwork.clone()), associated);
    }
    authorized_all(&host.lifecycle, binding, permissions, || {
        context.check()?;
        serde_json::to_value(result)
            .map_err(|_| HostError::new(ErrorCode::Internal, "Cannot encode cover save result"))
    })
}


