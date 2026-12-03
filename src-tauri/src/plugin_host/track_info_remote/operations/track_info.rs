use crate::{models::plugin_host::{ErrorCode, HostError, Request, Result}, plugin_host::{commands::HostState, remote::native::CallContext, requests::authorized_all}};
use serde_json::Value;
use tauri::Manager;

pub(crate) fn dispatch(app: &tauri::AppHandle, request: &Request, context: &CallContext<'_>) -> Result<Value> {
    let permission = match request.method.as_str() {
        "tracks.info.read" | "tracks.cover.original" => "tracks.metadata.read",
        "tracks.cover.update" | "tracks.cover.crop" => "tracks.metadata.write",
        "tracks.info.update" | "tracks.info.duration" => "tracks.metadata.write",
        _ => return Err(HostError::new(ErrorCode::NotFound, "Unknown track information method")),
    };
    let host = app.state::<HostState>();
    // Serialize authorization with the operation: a revoked caller cannot begin a file write.
    // File metadata and the library database are separate media; this does not promise rollback.
    authorized_all(&host.lifecycle, &context.access.consumer_binding, &["services.call", permission], || {
        context.check()?;
        let params = &request.params["request"];
        if request.method=="tracks.cover.crop" {
            if params["imageDataUrl"].is_null() {
                let image = params["imagePath"].as_str().ok_or_else(|| HostError::invalid("Missing image path"))?;
                if !std::path::Path::new(image).is_absolute() || image.contains('\0') {
                    return Err(HostError::invalid("Expected an absolute image path"));
                }
            }
            return encode(crate::plugin_host::artwork::covers::crop_cover_image(app.state::<crate::plugin_host::playback_remote::player::PlayerState>(),decode(params)?));
        }
        validate_local_reference(params)?;
        if request.method=="tracks.cover.original" {
            return encode(crate::plugin_host::artwork::covers::read_track_cover_original(app.state::<crate::plugin_host::playback_remote::player::PlayerState>(),params["path"].as_str().unwrap().into()));
        }
        if request.method != "tracks.info.read" {
            let identity=crate::models::sqlite_domain::TrackIdentity{
                id:params[if request.method=="tracks.cover.update"{"trackId"}else{"id"}].as_i64().ok_or_else(||HostError::invalid("Missing library track ID"))?,
                path:params["path"].as_str().unwrap().to_owned(),
            };
            if !crate::plugin_host::library_remote::repository::library_domain::matches_track(&app.state::<crate::plugin_host::storage::domain::Domains>(),identity,&crate::plugin_host::storage::sqlite::Control::from_remote(context))? {
                return Err(HostError::invalid("Track ID and path do not match the library"));
            }
        }
        context.check()?;
        match request.method.as_str() {
            "tracks.cover.update" => encode(crate::plugin_host::track_info_remote::metadata_io::update_track_cover(app.clone(),app.state::<crate::plugin_host::storage::domain::Domains>(),app.state::<crate::plugin_host::playback_remote::player::PlayerState>(),decode(params)?)),
            "tracks.info.read" => encode(crate::plugin_host::track_info_remote::metadata_io::read_track_audio_info(decode(params)?)),
            "tracks.info.update" => encode(crate::plugin_host::track_info_remote::metadata_io::update_track_metadata(&app.state::<crate::plugin_host::storage::domain::Domains>(), decode(params)?)),
            "tracks.info.duration" => encode(crate::plugin_host::track_info_remote::metadata_io::refresh_track_duration(&app.state::<crate::plugin_host::storage::domain::Domains>(), &crate::plugin_host::storage::sqlite::Control::from_remote(context), decode(params)?)),
            _ => unreachable!(),
        }
    })
}

fn decode<T: serde::de::DeserializeOwned>(value: &Value) -> Result<T> {
    serde_json::from_value(value.clone()).map_err(|_| HostError::invalid("Invalid track information request"))
}

fn encode<T: serde::Serialize>(response: crate::api_response::ApiResponse<T>) -> Result<Value> {
    if response.code != 1 { return Err(HostError::new(ErrorCode::Internal, response.message)); }
    serde_json::to_value(response.data).map_err(|_| HostError::new(ErrorCode::Internal, "Cannot encode track information"))
}

fn validate_local_reference(params: &Value) -> Result<()> {
    let path = params["path"].as_str().ok_or_else(|| HostError::invalid("Missing local track path"))?;
    if path.trim().is_empty() || path.len() > 32768 || path.contains('\0') || path.contains("://") {
        return Err(HostError::invalid("Expected a local track path"));
    }
    if params.get("title").is_some_and(|title| title.as_str().is_none_or(|value| value.trim().is_empty())) {
        return Err(HostError::invalid("Track title cannot be empty"));
    }
    Ok(())
}




