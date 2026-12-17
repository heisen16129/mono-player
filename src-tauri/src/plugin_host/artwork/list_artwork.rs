use serde_json::Value;
use tauri::AppHandle;

pub(crate) fn uses_originals(app: &AppHandle) -> bool {
    crate::plugin_host::settings_remote::persistence::read(app)
        .ok().flatten().is_some_and(|settings| settings["trackListCoverSource"] == "original")
}

/// Change only the response. Stored tracks and the playback queue keep their cover references.
pub(crate) fn use_originals(tracks: &mut Value) {
    let Some(tracks) = tracks.as_array_mut() else { return; };
    for track in tracks {
        use_original(track);
    }
}

pub(crate) fn use_original(track: &mut Value) {
    let Some(id) = track["id"].as_i64().filter(|id| *id > 0) else { return; };
    let Some(thumbnail) = track["artwork"].as_str().filter(|value| is_thumbnail(value)) else { return; };
    let Ok(mut url) = tauri::Url::parse(&super::protocol::track_original_url(id)) else { return; };
    url.query_pairs_mut().append_pair("thumbnail", thumbnail);
    track["artwork"] = Value::String(url.to_string());
}

pub(crate) fn use_thumbnails(tracks: &mut Value) {
    for track in tracks.as_array_mut().into_iter().flatten() {
        let Some(url) = track["artwork"].as_str().and_then(|value| tauri::Url::parse(value).ok()) else { continue; };
        if !(url.host_str() == Some("mono-image.localhost") || url.scheme() == "mono-image")
            || !url.path().starts_with("/track-original/") { continue; }
        if let Some((_, thumbnail)) = url.query_pairs().find(|(key, value)| key == "thumbnail" && is_thumbnail(value)) {
            track["artwork"] = Value::String(super::covers::display::url(&thumbnail));
        }
    }
}

fn is_thumbnail(value: &str) -> bool {
    super::covers::display::parts(value).is_some_and(|(area, _)| area == "cover-thumbnails")
}
