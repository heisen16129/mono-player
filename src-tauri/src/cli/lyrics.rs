use crate::plugin_host::local_lyrics_remote::lyrics as local;
use crate::plugin_host::playback_remote::player;
use serde_json::{json, Value};
use tauri::AppHandle;

pub(super) fn current(app: &AppHandle) -> Result<Value, String> {
    let Some(current) = player::current::read(app)? else {
        return Ok(json!({"source":null,"position":0,"lines":[]}));
    };
    let current = serde_json::to_value(current).map_err(|error| error.to_string())?;
    let track = &current["track"];
    let mut bundle = track["lyrics"].clone();
    if bundle["lyrics"].as_array().is_none_or(Vec::is_empty) {
        if let (Some(provider), Some(id)) = (track["sourceProviderId"].as_str(), track["sourceId"].as_str()) {
            bundle = match super::services::call(app, "mono.music-source-host-service", "resolveLyrics", json!({
                "sourceId":provider, "trackId":id, "sourceRaw":track["sourceRaw"],
                "playbackGuard":{"providerId":provider,"sourceId":id}
            })) {
                Ok(value) => value,
                Err(error) if error.code == crate::models::plugin_host::ErrorCode::NotFound => Value::Null,
                Err(error) => return Err(error.message),
            };
        } else if let Some(path) = track["path"].as_str().filter(|path| std::path::Path::new(path).is_absolute()) {
            let artist = track["artist"].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join(" / ");
            bundle = serde_json::to_value(local::read_local_lyrics_bundle_for_track(
                app, path, track["title"].as_str(), Some(&artist),
            )?).map_err(|error| error.to_string())?;
        }
    }
    let default = bundle["defaultFormat"].as_str();
    let lines = bundle["lyrics"].as_array().into_iter().flatten()
        .filter(|variant| variant["content"].as_str().is_some_and(|content| !content.trim().is_empty()))
        .min_by_key(|variant| default.is_some() && variant["format"].as_str() != default)
        .map(|variant| local::parse_lyrics_content_with_format(
            variant["content"].as_str().unwrap_or_default(), variant["format"].as_str(),
        )).unwrap_or_default();
    Ok(json!({"source":current["source"],"position":current["position"],"title":track["title"],"lines":lines}))
}
