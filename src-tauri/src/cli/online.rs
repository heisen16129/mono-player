use serde_json::{json, Value};
use std::{collections::VecDeque, sync::Mutex, time::{Duration, Instant}};
use tauri::{AppHandle, Manager};

const SERVICE: &str = "mono.music-source-host-service";
const TTL: Duration = Duration::from_secs(30 * 60);
const CAPACITY: usize = 256;

#[derive(Default)]
pub(super) struct Results(Mutex<VecDeque<(String, Instant, Value)>>);

pub(super) fn result_track(app: &AppHandle, id: &str) -> Result<Value, String> {
    let state = app.state::<Results>();
    let mut results = state.0.lock().map_err(|_| "Search results are unavailable")?;
    results.retain(|(_, timestamp, _)| timestamp.elapsed() < TTL);
    results.iter().find(|(key, _, _)| key == id).map(|(_, _, track)| track.clone())
        .ok_or_else(|| "Search result is unknown or expired. Run mono-cli search again.".into())
}

pub(super) fn sources(app: &AppHandle) -> Result<Vec<Value>, String> {
    let response = super::services::call(app, SERVICE, "listSources", json!({"capability":"music"}))
        .map_err(|error| error.message)?;
    let providers = response.as_array().ok_or("Invalid source list response")?;
    Ok(providers.iter().filter(|item| item["enabled"] == true).map(|item|
        json!({"id":item["id"],"pluginId":item["pluginId"],"name":item["name"]})
    ).collect())
}

pub(super) fn search(app: &AppHandle, query: &str, source: Option<&str>, limit: usize) -> Result<Value, String> {
    let keyword = query.trim();
    if keyword.is_empty() || !(1..=100).contains(&limit) {
        return Err("Search requires a keyword and a limit between 1 and 100".into());
    }
    let sources = sources(app)?;
    let provider = match source {
        Some(source) => {
            let mut matches = sources.iter().filter(|item| ["id", "pluginId", "name"]
                .iter().any(|key| item[*key].as_str() == Some(source)));
            let provider = matches.next().ok_or("Music source is unavailable. Run mono-cli sources list.")?;
            if matches.next().is_some() {
                return Err("More than one source matches. Use the source ID from mono sources list.".into());
            }
            provider
        }
        None => sources.first().ok_or("No enabled online music sources")?,
    };
    let source_id = provider["id"].as_str().ok_or("Invalid music source ID")?;
    let response = super::services::call(app, SERVICE, "search", json!({
        "capability":"music", "sourceId":source_id, "keyword":keyword, "limit":limit
    })).map_err(|error| error.message)?;
    let page: Value = serde_json::from_str(response.as_str().ok_or("Invalid search response")?)
        .map_err(|error| error.to_string())?;
    let tracks = page["tracks"].as_array().ok_or("Search response has no track list")?;
    let state = app.state::<Results>();
    let mut results = state.0.lock().map_err(|_| "Search results are unavailable")?;
    results.retain(|(_, timestamp, _)| timestamp.elapsed() < TTL);
    let mut rows = Vec::new();
    for track in tracks.iter().take(limit) {
        let track_id = track["id"].as_str().ok_or("Invalid source track ID")?;
        let id = format!("s-{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
        let saved = json!({
            "id":0,"path":format!("plugin://{source_id}/{track_id}"),"title":track["title"],
            "artist":track["artist"],"album":track["album"],"duration":track["duration"],
            "artwork":track["artwork"],"sourceRaw":track["sourceRaw"],
            "sourceProviderId":source_id,"sourceId":track_id,"sourceName":provider["name"]
        });
        rows.push(json!({
            "id":id,"sourceTrackId":track_id,"title":track["title"],"artist":track["artist"],
            "album":track["album"],"duration":track["duration"],"providerId":source_id,
            "providerName":provider["name"]
        }));
        if results.len() >= CAPACITY { results.pop_front(); }
        results.push_back((id, Instant::now(), saved));
    }
    Ok(json!(rows))
}

pub(super) fn download(app: &AppHandle, id: &str, quality: Option<String>, directory: Option<String>) -> Result<Value, String> {
    let track = result_track(app, id)?;
    let mut params = json!({
        "sourceId":track["sourceProviderId"], "trackId":track["sourceId"], "track":track
    });
    if let Some(directory) = directory { params["downloadDir"] = json!(directory); }
    if let Some(quality) = quality { params["qualityId"] = json!(quality); }
    super::services::call(app, SERVICE, "downloadMusic", params).map_err(|error| error.message)
}
