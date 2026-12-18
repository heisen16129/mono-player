
use crate::{
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{commands::HostState, gateway::library_permissions, requests::authorized_all},
};
use serde_json::Value;
use tauri::Manager;

pub(crate) fn dispatch_remote(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    if crate::plugin_host::library_remote::operations::library_reads::accepts(&request.method) {
        let permissions=library_permissions(&request.method).ok_or_else(||HostError::invalid("Unknown library read"))?;
        let host=app.state::<HostState>();
        authorized_all(&host.lifecycle,&context.access.consumer_binding,permissions,||context.check())?;
        let control=crate::plugin_host::storage::sqlite::Control::from_remote(context);
        let mut value=crate::plugin_host::library_remote::operations::library_reads::read(&app.state::<crate::plugin_host::storage::domain::Domains>(),request,&control)?;
        use crate::plugin_host::artwork::list_artwork;
        if list_artwork::uses_originals(app) {
            if request.method == "library.statistics" {
                for folder in value.get_mut("folders").and_then(Value::as_array_mut).into_iter().flatten() {
                    if let Some(covers) = folder.get_mut("covers") { list_artwork::use_originals(covers); }
                }
                for key in ["albums", "artists"] {
                    for group in value.get_mut(key).and_then(Value::as_array_mut).into_iter().flatten() {
                        if let Some(cover) = group.get_mut("cover") { list_artwork::use_original(cover); }
                    }
                }
            } else if request.method == "library.folderSummaries" {
                for folder in value.as_array_mut().into_iter().flatten() {
                    if let Some(covers) = folder.get_mut("covers") { list_artwork::use_originals(covers); }
                }
            } else if request.method == "library.search" {
                for key in ["tracks", "latestAddedTracks", "recentPlayedTracks"] {
                    if let Some(tracks) = value.get_mut(key) { list_artwork::use_originals(tracks); }
                }
            } else {
                list_artwork::use_originals(&mut value);
            }
        }
        context.check()?;return Ok(value);
    }
    let host=app.state::<HostState>();
    let permissions=library_permissions(&request.method).ok_or_else(||HostError::new(ErrorCode::NotFound,"Unknown library method"))?;
    authorized_all(&host.lifecycle,&context.access.consumer_binding,permissions,||context.check())?;
    let engine=app.state::<crate::plugin_host::storage::domain::Domains>();
    let control=crate::plugin_host::storage::sqlite::Control::from_remote(context);
    if matches!(request.method.as_str(), "library.playlist" | "library.playlistSummaries") {
        let id = if request.method == "library.playlist" {
            Some(request.params["id"].as_str().ok_or_else(|| HostError::invalid("Playlist ID is required"))?.to_owned())
        } else { None };
        let mut value = crate::plugin_host::library_remote::repository::collections_domain::read_playlist(&engine, id, &control)?;
        if let Some(tracks) = value.get_mut("tracks") {
            use crate::plugin_host::artwork::list_artwork;
            if list_artwork::uses_originals(app) { list_artwork::use_originals(tracks); }
        }
        context.check()?;
        return Ok(value);
    }
    let (mut value,event)=if matches!(request.method.as_str(),"library.favorites"|"library.playlists") {
        if !request.params.as_object().is_some_and(|params|params.is_empty()){return Err(HostError::invalid("Core library reads accept an empty object"));}
        (crate::plugin_host::library_remote::repository::collections_domain::read(&engine,request.method=="library.favorites",&control).map_err(collection_error)?,None)
    }else{
        let input=serde_json::from_value(serde_json::json!({"method":request.method,"params":request.params})).map_err(|_|HostError::invalid("Invalid collection parameters"))?;
        let(value,event)=crate::plugin_host::library_remote::repository::collections_domain::mutate(&engine,input,&control).map_err(collection_error)?;(value,Some(event))
    };
    if let Some(event)=event {let _=crate::plugin_host::service_events::emit_library(app,event);}
    use crate::plugin_host::artwork::list_artwork;
    if matches!(request.method.as_str(), "library.favorites" | "library.playlists") {
        apply_collection_cover_source(&request.method, &mut value, list_artwork::uses_originals(app));
    }
    context.check()?;Ok(value)
}

fn apply_collection_cover_source(method: &str, value: &mut Value, originals: bool) {
    use crate::plugin_host::artwork::list_artwork;
    if !originals { return; }
    match method {
        "library.favorites" => {
            for item in value.get_mut("items").and_then(Value::as_array_mut).into_iter().flatten() {
                if let Some(track) = item.get_mut("track") { list_artwork::use_original(track); }
            }
        }
        "library.playlists" => {
            for item in value.as_array_mut().into_iter().flatten() {
                if let Some(tracks) = item.get_mut("tracks") { list_artwork::use_originals(tracks); }
            }
        }
        _ => {}
    }
}

fn collection_error(error:HostError)->HostError {
    if matches!(error.message.as_str(),"歌曲路径不能为空"|"歌单名称不能为空"|"已存在同名歌单"|"歌单不存在"){return HostError::invalid(error.message);}
    if error.code==ErrorCode::Conflict{return HostError::new(ErrorCode::Conflict,"Collection update conflicted; refresh before retrying");}
    if matches!(error.code,ErrorCode::Cancelled|ErrorCode::PluginDisabled|ErrorCode::ServiceUnavailable){return error;}
    HostError::new(ErrorCode::ServiceUnavailable,"Collection update failed")
}

#[cfg(test)]
mod collection_cover_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn favorites_cover_setting_applies_to_nested_tracks() {
        let thumbnail = "http://mono-image.localhost/cover-thumbnails/cover.jpg";
        let fixture = json!({"items":[
            {"id":51, "track":{"id":17, "artwork":thumbnail}},
            {"id":52, "track":{"id":18, "artwork":null}}
        ],"statistics":{"count":2}});
        let mut response = fixture.clone();
        apply_collection_cover_source("library.favorites", &mut response, false);
        assert_eq!(response, fixture);
        apply_collection_cover_source("library.favorites", &mut response, true);
        let original = tauri::Url::parse(response["items"][0]["track"]["artwork"].as_str().unwrap()).unwrap();
        assert_eq!(original.path(), "/track-original/17");
        assert_eq!(original.query_pairs().find(|(key, _)| key == "thumbnail").unwrap().1, thumbnail);
        assert_eq!(response["items"][0]["id"], fixture["items"][0]["id"]);
        assert_eq!(response["items"][1], fixture["items"][1]);
        assert_eq!(response["statistics"], fixture["statistics"]);
    }

    #[test]
    fn playlists_keep_custom_cover_and_apply_setting_only_to_tracks() {
        let thumbnail = "http://mono-image.localhost/cover-thumbnails/track.jpg";
        let cover = "http://mono-image.localhost/custom-covers/playlist.jpg";
        let mut response = json!([{"cover":cover,"tracks":[{"id":9,"artwork":thumbnail}]}]);
        apply_collection_cover_source("library.playlists", &mut response, true);
        assert_eq!(response[0]["cover"], cover);
        assert!(response[0]["tracks"][0]["artwork"].as_str().unwrap().contains("/track-original/9?"));
    }
}
