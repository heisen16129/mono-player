use serde_json::{json, Value};
use std::{collections::VecDeque, time::{SystemTime,UNIX_EPOCH}};
use crate::{location::{self,Result},ipc::RemoteClient};
use serde::{Serialize,Deserialize};

const SERVICE: &str = "mono.music-source-host-service";
const TTL:u64=30*60;
const CAPACITY:usize=256;
const CACHE:&str="cli-search-results.json";
#[derive(Serialize,Deserialize)]
struct Results{pid:u64,rows:VecDeque<(String,u64,Value)>}
fn now()->u64{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()}
fn results(app:&RemoteClient<'_>)->Result<Results>{
    let status=app.control("host.status",json!({}))?;
    let pid=status["pid"].as_u64().ok_or("Mono host identity is unavailable")?;
    let mut value=location::read_client_cache(&location::locate()?.root,CACHE)?.and_then(|data|serde_json::from_slice::<Results>(&data).ok())
        .filter(|value|value.pid==pid).unwrap_or_else(||Results{pid,rows:VecDeque::new()});
    value.rows.retain(|(_,timestamp,_)|now().saturating_sub(*timestamp)<TTL);
    while value.rows.len()>CAPACITY{value.rows.pop_front();}
    Ok(value)
}

pub(super) fn result_track(app:&RemoteClient<'_>,id:&str)->Result<Value>{
    Ok(results(app)?.rows.iter().find(|(key,_,_)|key==id).map(|(_,_,track)|track.clone())
        .ok_or("Search result is unknown or expired. Run mono-cli search again.")?)
}

pub(super) fn sources(app: &RemoteClient<'_>) -> Result<Vec<Value>> {
    let response = app.call(SERVICE, "listSources", json!({"capability":"music"}))
        ?;
    let providers = response.as_array().ok_or("Invalid source list response")?;
    Ok(providers.iter().filter(|item| item["enabled"] == true).map(|item|
        json!({"id":item["id"],"pluginId":item["pluginId"],"name":item["name"]})
    ).collect())
}

pub(super) fn search(app: &RemoteClient<'_>, query: &str, source: Option<&str>, limit: usize) -> Result<Value> {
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
    let response = app.call(SERVICE, "search", json!({
        "capability":"music", "sourceId":source_id, "keyword":keyword, "limit":limit
    }))?;
    let page: Value = serde_json::from_str(response.as_str().ok_or("Invalid search response")?)
        .map_err(|error| error.to_string())?;
    let tracks = page["tracks"].as_array().ok_or("Search response has no track list")?;
    let mut results = results(app)?;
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
        if results.rows.len() >= CAPACITY { results.rows.pop_front(); }
        results.rows.push_back((id, now(), saved));
    }
    location::write_client_cache(&location::locate()?.root,CACHE,&serde_json::to_vec(&results)?)?;
    Ok(json!(rows))
}

pub(super) fn download(app: &RemoteClient<'_>, id: &str, quality: Option<String>, directory: Option<String>) -> Result<Value> {
    let track = result_track(app, id)?;
    let mut params = json!({
        "sourceId":track["sourceProviderId"], "trackId":track["sourceId"], "track":track
    });
    if let Some(directory) = directory { params["downloadDir"] = json!(directory); }
    if let Some(quality) = quality { params["qualityId"] = json!(quality); }
    app.call(SERVICE, "downloadMusic", params)
}
