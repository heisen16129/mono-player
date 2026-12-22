use crate::{
    models::Track,
    plugin_host::{
        library_remote::{models::library_api::TrackQuery, repository::library_domain},
        playback_remote::player,
        requests::Deadline,
        storage::{domain::Domains, sqlite::Control},
    },
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{AppHandle, Manager};

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "command", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Command {
    Plugins { operation: super::plugins::Action },
    Status,
    Stop,
    Now,
    Songs { query: Option<String>, limit: usize, offset: usize },
    Sources,
    SearchOnline { query: String, source: Option<String>, limit: usize },
    PlayResult { id: String },
    DownloadAdd { id: String, quality: Option<String>, directory: Option<String> },
    Downloads,
    DownloadControl { id: String, action: DownloadAction },
    Lyrics,
    Song { id: i64 },
    PlaySong { id: i64 },
    PlayFile { path: String },
    PlayAlbum { name: String, from: usize },
    Albums,
    Playlists,
    Playlist { id: String },
    PlayPlaylist { id: String, from: usize },
    Queue,
    QueueAdd { song: Option<i64>, playlist: Option<String>, next: bool },
    QueuePlay { position: usize },
    QueueMove { from: usize, to: usize },
    QueueRemove { position: usize },
    QueueClear,
    Favorites,
    FavoriteAdd { id: i64 },
    FavoriteRemove { id: i64 },
    PlaylistCreate { name: String },
    PlaylistRename { id: String, name: String },
    PlaylistDelete { id: String },
    PlaylistAdd { id: String, song: i64 },
    PlaylistRemove { id: String, position: usize },
    LibraryFolders,
    LibraryAddFolder { path: String },
    ScanStart,
    ScanState { id: String },
    LibraryHistory { limit: usize },
    Repeat { mode: String },
    Shuffle { enabled: bool },
    Pause,
    PlaybackStop,
    Resume,
    Next,
    Previous,
    Volume { percent: u8 },
    Seek { seconds: u64 },
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum DownloadAction { Pause, Resume, Retry, Cancel }

pub(super) fn dispatch(app: &AppHandle, command: Command, profile: &str) -> Result<Value, String> {
    let domains = app.state::<Domains>();
    let control = Control::new(Deadline::after(Duration::from_secs(20)));
    let track = |id| -> Result<Track, String> {
        library_domain::playback::playback_track(&domains, TrackQuery { track_id: id }, &control)
            .map_err(|error| error.message)?.ok_or_else(|| format!("Song {id} was not found"))
    };
    let favorite = |method:&str, params| super::services::call(app, crate::plugin_host::favorite_host_service::SERVICE, method, params)
        .map_err(|error| error.message);
    let call_playlist = |method: &str, params| super::services::call(app, crate::plugin_host::playlist_host_service::SERVICE, method, params)
        .map_err(|error| error.message);
    let playlists = || call_playlist("playlists", json!({}));
    let playlist = |id: &str| -> Result<Value, String> {
        playlists()?.as_array().into_iter().flatten()
            .find(|entry| entry["id"].as_str() == Some(id)).cloned()
            .ok_or_else(|| format!("Playlist {id} was not found"))
    };
    let mut result = match command {
        Command::Plugins { operation } => super::plugins::dispatch(app, operation),
        Command::Status => {
            let bar = playback(app, "readPlaybackBar", json!({}))?;
            Ok(json!({"running":true,"profile":profile,"pid":std::process::id(),"playback":playback_summary(&bar)}))
        }
        Command::Stop => Ok(json!({"stopping":true})),
        Command::Now => {
            let bar = playback(app, "readPlaybackBar", json!({}))?;
            let summary = playback_summary(&bar);
            let artist = summary["artist"].as_array().into_iter().flatten()
                .filter_map(Value::as_str).collect::<Vec<_>>().join(" / ");
            Ok(json!({
                "source": bar["current"]["source"],
                "title": summary["title"].as_str().unwrap_or("Mono Player"),
                "artist": artist,
                "playback": summary,
            }))
        }
        Command::Songs { query, limit, offset } => {
            if !(1..=200).contains(&limit) { return Err("Limit must be between 1 and 200".into()); }
            let tracks = if let Some(query) = query {
                library_domain::search(&domains, query, &control).map_err(|error| error.message)?.tracks
            } else {
                library_domain::read(&domains, library_domain::List::All, &control).map_err(|error| error.message)?
            };
            Ok(json!(tracks.into_iter().skip(offset).take(limit).collect::<Vec<_>>()))
        }
        Command::Song { id } => Ok(json!(track(id)?)),
        Command::Sources | Command::SearchOnline { .. } if !online_enabled(profile) =>
            Err(format!("Profile {profile} does not enable online sources")),
        Command::Sources => Ok(json!(super::online::sources(app)?)),
        Command::SearchOnline { query, source, limit } => super::online::search(app, &query, source.as_deref(), limit),
        Command::PlayResult { id } => {
            let track = super::online::result_track(app, &id)?;
            play_track(app, serde_json::from_value(track).map_err(|error| error.to_string())?)
        }
        Command::DownloadAdd { id, quality, directory } => super::online::download(app, &id, quality, directory),
        Command::Downloads => downloads(app, "snapshot", json!({})),
        Command::DownloadControl { id, action } => {
            let method = match action {
                DownloadAction::Pause => "pause",
                DownloadAction::Resume => "resume",
                DownloadAction::Retry => "retry",
                DownloadAction::Cancel => "clearRecord",
            };
            downloads(app, method, json!({"id":id}))
        }
        Command::Lyrics => super::lyrics::current(app),
        Command::PlaySong { id } => playback(app, "playTrackById", json!({"trackId":id})),
        Command::PlayFile { path } => {
            let path = crate::plugin_host::storage_files::local::canonicalize(path).map_err(|error| error.to_string())?;
            if !path.is_file() || !crate::plugin_host::library_remote::scanner::is_audio_file(&path) {
                return Err("Path is not a supported audio file".into());
            }
            let track = serde_json::from_value(json!({"id":0,"title":path.file_stem().unwrap_or_default().to_string_lossy(),"path":path}))
                .map_err(|error| error.to_string())?;
            play_track(app, track)
        }
        Command::PlayAlbum { name, from } => {
            let mut tracks = library_domain::read(&domains, library_domain::List::All, &control).map_err(|error| error.message)?;
            let normalized = name.to_lowercase();
            tracks.retain(|track| track.album.as_ref().is_some_and(|album| album.to_lowercase() == normalized || album_id(album) == name));
            tracks.sort_by_key(|track| (track.track_number.unwrap_or(u32::MAX), track.id));
            play_tracks(app, tracks, from)
        }
        Command::Albums => {
            let tracks = library_domain::read(&domains, library_domain::List::All, &control).map_err(|error| error.message)?;
            let mut albums = std::collections::BTreeMap::new();
            for album in tracks.into_iter().filter_map(|track| track.album).filter(|album| !album.is_empty()) {
                *albums.entry(album).or_insert(0usize) += 1;
            }
            Ok(json!(albums.into_iter().map(|(name, count)| json!({"id":album_id(&name),"name":name,"count":count})).collect::<Vec<_>>()))
        }
        Command::Playlists => Ok(json!(playlists()?.as_array().into_iter().flatten().map(|entry|
            json!({"id":entry["id"],"name":entry["name"],"count":entry["tracks"].as_array().map_or(0, Vec::len)})
        ).collect::<Vec<_>>())),
        Command::Playlist { id } => playlist(&id),
        Command::PlayPlaylist { id, from } => {
            let tracks = serde_json::from_value(playlist(&id)?["tracks"].clone()).map_err(|error| error.to_string())?;
            play_tracks(app, tracks, from)
        }
        Command::PlaylistCreate { name } => {
            let result = call_playlist("createPlaylist", json!({"name":name,"cover":null,"tracks":[]}))?;
            result.as_array().into_iter().flatten().find(|entry| entry["name"].as_str() == Some(name.trim()))
                .cloned().ok_or_else(|| "Created playlist could not be read".into())
        }
        Command::PlaylistRename { id, name } => call_playlist("renamePlaylist", json!({"id":id,"name":name})),
        Command::PlaylistDelete { id } => { playlist(&id)?; call_playlist("deletePlaylist", json!({"id":id})) }
        Command::PlaylistAdd { id, song } => call_playlist("editPlaylistTracks", json!({"id":id,"tracks":[track(song)?],"add":true})),
        Command::PlaylistRemove { id, position } => {
            let row = playlist(&id)?;
            let item = row["tracks"].get(index(position)?).ok_or("Playlist position was not found")?;
            call_playlist("editPlaylistTracks", json!({"id":id,"tracks":[item],"add":false}))
        }
        Command::Favorites => favorite("favorites", json!({})),
        Command::FavoriteAdd { id } => favorite("addFavorite", json!({"track":track(id)?})),
        Command::FavoriteRemove { id } => favorite("removeFavorite", json!({"id":id})),
        Command::LibraryFolders => Ok(json!(library_domain::directories(&domains, &control).map_err(|error| error.message)?.unwrap_or_default())),
        Command::LibraryAddFolder { path } => {
            let mut directories = library_domain::directories(&domains, &control).map_err(|error| error.message)?.unwrap_or_default();
            let path = crate::plugin_host::storage_files::local::canonicalize(path).map_err(|error| error.to_string())?;
            if !path.is_dir() { return Err("Path is not a music directory".into()); }
            directories.push(path.to_string_lossy().into_owned());
            super::services::library(app, "setDirectories", json!({"paths":directories}))
        }
        Command::ScanStart => {
            let directories = library_domain::directories(&domains, &control).map_err(|error| error.message)?.unwrap_or_default();
            super::services::library(app, "startScan", json!({"paths":directories}))
        }
        Command::ScanState { id } => Ok(json!({
            "outcome":super::services::library(app, "scanResult", json!({"jobId":id}))?,
            "progress":super::services::library(app, "scanState", json!({}))?,
        })),
        Command::LibraryHistory { limit } => {
            if !(1..=200).contains(&limit) { return Err("Limit must be between 1 and 200".into()); }
            let tracks = library_domain::read(&domains, library_domain::List::Recent, &control).map_err(|error| error.message)?;
            Ok(json!(tracks.into_iter().take(limit).collect::<Vec<_>>()))
        }
        Command::Queue => call_queue(app, "readQueue", json!({})),
        Command::QueuePlay { position } => call_queue(app, "playQueueIndex", json!({"index":index(position)?})),
        Command::QueueMove { from, to } =>
            Ok(json!(player::queue_commands::edit_positions(app, Some((index(from)?, Some(index(to)?))))?)),
        Command::QueueRemove { position } =>
            Ok(json!(player::queue_commands::edit_positions(app, Some((index(position)?, None)))?)),
        Command::QueueClear => Ok(json!(player::queue_commands::edit_positions(app, None)?)),
        Command::QueueAdd { song, playlist: list, next } => {
            let mut tracks = match (song, list) {
                (Some(id), None) => vec![track(id)?],
                (None, Some(id)) => serde_json::from_value(playlist(&id)?["tracks"].clone()).map_err(|error| error.to_string())?,
                _ => return Err("Specify either a song or a playlist".into()),
            };
            if next { tracks.reverse(); }
            for track in tracks {
                let track = player::model_track_to_queue_track(track);
                if next { player::queue_commands::insert_next(app, track)?; }
                else { player::queue_commands::append(app, track)?; }
            }
            player::session::save_logged(app);
            Ok(json!(player::read_queue_snapshot(app)?))
        }
        Command::Repeat { mode } => {
            let value = match mode.as_str() {
                "one" => "fixed", "all" => "repeat", _ => return Err("Expected one or all".into()),
            };
            call_queue(app, "setPlaybackMode", json!({"playbackMode":value}))
        }
        Command::Shuffle { enabled } => {
            let mode = if enabled { "shuffle" } else { "repeat" };
            call_queue(app, "setPlaybackMode", json!({"playbackMode":mode}))
        }
        Command::PlaybackStop => playback(app, "stop", json!({"fade":false})),
        Command::Pause => playback(app, "pause", json!({})),
        Command::Resume => playback(app, "resume", json!({})),
        Command::Next => call_queue(app, "next", json!({})),
        Command::Previous => call_queue(app, "previous", json!({})),
        Command::Volume { percent } if percent <= 100 =>
            super::services::call(app, crate::plugin_host::audio_output_service::SERVICE, "setVolume", json!({"volume":f64::from(percent)/100.0})).map_err(|error| error.message),
        Command::Volume { .. } => Err("Volume must be between 0 and 100".into()),
        Command::Seek { seconds } => playback(app, "seek", json!({"seconds":seconds})),
    }?;
    // CLI queue output has historically included song metadata, including in JSON mode.
    if result["sources"].is_array() {
        if let Some(entries) = result.get_mut("tracks").and_then(Value::as_array_mut) {
            let ids: Vec<_> = entries.iter().filter_map(Value::as_i64).collect();
            if !ids.is_empty() {
                let mut tracks: std::collections::HashMap<_, _> = library_domain::playback::playback_tracks(&domains, ids, &control)
                    .map_err(|error| error.message)?.into_iter().map(|track| (track.id, player::model_track_to_queue_track(track))).collect();
                for entry in entries {
                    if let Some(track) = entry.as_i64().and_then(|id| tracks.remove(&id)) {
                        *entry = serde_json::to_value(track).map_err(|error| error.to_string())?;
                    }
                }
            }
        }
    }
    Ok(result)
}

fn playback_summary(bar: &Value) -> Value {
    let current = &bar["current"];
    let track = &current["track"];
    let audio = &bar["audio"];
    let loaded = audio["currentPath"].is_string() && audio["currentPath"] == current["source"];
    let path = if loaded {
        audio["currentPath"].as_str()
    } else {
        track["path"].as_str().or_else(|| current["source"].as_str())
    };
    let source_type = if loaded { audio["sourceType"].as_str() } else {
        path.and_then(|path| {
            if std::path::Path::new(path).is_absolute() {
                Some("local")
            } else if path.starts_with("plugin://") || path.starts_with("https://") || path.starts_with("http://") {
                Some("url")
            } else {
                None
            }
        })
    };
    json!({
        "state": bar["state"],
        "playbackMode": bar["playbackMode"],
        "currentPath": path,
        "title": track["title"],
        "artist": track["artist"],
        "position": current["position"].as_f64().unwrap_or(0.0),
        "duration": track["duration"].as_f64().or_else(|| loaded.then(|| audio["duration"].as_f64()).flatten()),
        "sourceType": source_type,
        "isPlaying": loaded && audio["isPlaying"] == true,
        "isBuffering": loaded && audio["isBuffering"] == true,
        "isCrossfading": loaded && audio["isCrossfading"] == true,
        "isMuted": audio["isMuted"],
        "volume": audio["volume"],
        "speed": audio["speed"],
        "activeCachePath": if loaded { audio["activeCachePath"].as_str() } else { None },
        "lastError": audio["lastError"],
    })
}

fn downloads(app: &AppHandle, method: &str, params: Value) -> Result<Value, String> {
    super::services::call(app, "mono.download-host-service", method, params).map_err(|error| error.message)
}

fn online_enabled(profile: &str) -> bool {
    crate::plugin_host::profile::cli_profiles().iter().find(|(name, _)| *name == profile)
        .and_then(|(_, source)| serde_json::from_str::<Value>(source).ok())
        .and_then(|profile| profile["entries"].as_array().cloned())
        .is_some_and(|entries| entries.iter().any(|entry| entry["id"] == "mono.music-source-host-service"))
}

fn album_id(name: &str) -> String {
    use sha2::{Digest, Sha256};
    format!("album-{:x}", Sha256::digest(name.as_bytes()))
}

fn index(position: usize) -> Result<usize, String> {
    position.checked_sub(1).ok_or_else(|| "Positions start at 1".into())
}

fn play_track(app: &AppHandle, track: Track) -> Result<Value, String> {
    playback(app, "play", json!({"track":player::model_track_to_queue_track(track)}))
}

fn play_tracks(app: &AppHandle, tracks: Vec<Track>, from: usize) -> Result<Value, String> {
    let index = from.checked_sub(1).filter(|index| *index < tracks.len())
        .ok_or("Requested position is outside the song list")?;
    let source = tracks[index].path.clone();
    let queue = tracks.into_iter().map(player::model_track_to_queue_track).collect::<Vec<_>>();
    let mode = player::read_queue_snapshot(app)?.playback_mode;
    call_queue(app, "startQueue", json!({
        "tracks":queue,"requestedSource":source,"playbackMode":mode,"startPosition":0
    }))
}

fn call_queue(app: &AppHandle, method: &str, params: Value) -> Result<Value, String> {
    super::services::call(app, crate::plugin_host::playback_queue_service::SERVICE, method, params).map_err(|error| error.message)
}

fn playback(app: &AppHandle, method: &str, params: Value) -> Result<Value, String> {
    super::services::call(app, "mono.playback-host-service", method, params).map_err(|error| error.message)
}
