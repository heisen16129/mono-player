use serde_json::{json, Value};
use crate::{location::Result, ipc::RemoteClient};

use crate::command::{Command, DownloadAction};

pub(crate) fn dispatch(app: &RemoteClient<'_>, command: Command) -> Result<Value> {
    let list = || app.call("mono.library-host-service","list",json!({}));
    let track = |id| -> Result<Value> {
        Ok(list()?.as_array().into_iter().flatten().find(|item| item["id"].as_i64()==Some(id)).cloned()
            .ok_or_else(|| format!("Song {id} was not found"))?)
    };
    let favorite = |method:&str, params| app.call("mono.favorite-host-service", method, params)
        ;
    let call_playlist = |method: &str, params| app.call("mono.playlist-host-service", method, params)
        ;
    let playlists = || call_playlist("playlists", json!({}));
    let playlist = |id: &str| -> Result<Value> {
        Ok(playlists()?.as_array().into_iter().flatten()
            .find(|entry| entry["id"].as_str() == Some(id)).cloned()
            .ok_or_else(|| format!("Playlist {id} was not found"))?)
    };
    let mut result = match command {
        Command::Plugins { operation } => super::plugins::dispatch(app, operation),
        Command::Status => {
            let mut status = app.control("host.status",json!({}))?;
            if status["stopping"] != true {
                let bar = playback(app,"readPlaybackBar",json!({}))?;
                status["playback"] = playback_summary(&bar);
            }
            Ok(status)
        }
        Command::Stop => app.control("host.stop",json!({})),
        Command::WebStatus => app.control("host.web.status",json!({})),
        Command::WebStart { port, open } => app.control("host.web.start",json!({"port":port,"open":open})),
        Command::WebStop => app.control("host.web.stop",json!({})),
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
                app.call("mono.library-host-service","search",json!({"query":query}))?["tracks"].clone()
            } else { list()? };
            Ok(json!(tracks.as_array().into_iter().flatten().skip(offset).take(limit).collect::<Vec<_>>()))
        }
        Command::Song { id } => track(id),
        Command::Sources => Ok(json!(super::online::sources(app)?)),
        Command::SearchOnline { query, source, limit } => super::online::search(app, &query, source.as_deref(), limit),
        Command::PlayResult { id } => {
            let track = super::online::result_track(app, &id)?;
            play_track(app, track)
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
            let path = std::fs::canonicalize(path)?;
            if !path.is_file() { return Err("Path is not an audio file".into()); }
            let title=path.file_stem().unwrap_or_default().to_string_lossy();
            play_track(app,json!({"id":0,"title":title,"path":path}))
        }
        Command::PlayAlbum { name, from } => {
            let normalized=name.to_lowercase();
            let mut tracks = list()?.as_array().into_iter().flatten().filter(|track|
                track["album"].as_str().is_some_and(|album|album.to_lowercase()==normalized || album_id(album)==name)
            ).cloned().collect::<Vec<_>>();
            tracks.sort_by_key(|track| (track["trackNumber"].as_u64().unwrap_or(u64::MAX), track["id"].as_i64().unwrap_or_default()));
            play_tracks(app, tracks, from)
        }
        Command::Albums => {
            let value=list()?;
            let mut albums=std::collections::BTreeMap::new();
            for album in value.as_array().into_iter().flatten().filter_map(|track|track["album"].as_str()).filter(|album|!album.is_empty()) {
                *albums.entry(album).or_insert(0usize)+=1;
            }
            Ok(json!(albums.into_iter().map(|(name,count)|json!({"id":album_id(name),"name":name,"count":count})).collect::<Vec<_>>()))
        }
        Command::Playlists => Ok(json!(playlists()?.as_array().into_iter().flatten().map(|entry|
            json!({"id":entry["id"],"name":entry["name"],"count":entry["tracks"].as_array().map_or(0, Vec::len)})
        ).collect::<Vec<_>>())),
        Command::Playlist { id } => playlist(&id),
        Command::PlayPlaylist { id, from } => {
            let tracks = playlist(&id)?["tracks"].as_array().cloned().ok_or("Invalid playlist tracks")?;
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
        Command::LibraryFolders => app.call("mono.library-host-service","directories",json!({})),
        Command::LibraryAddFolder { path } => {
            let mut directories = app.call("mono.library-host-service","directories",json!({}))?.as_array().cloned().unwrap_or_default();
            let path = std::fs::canonicalize(path)?;
            if !path.is_dir() { return Err("Path is not a music directory".into()); }
            directories.push(json!(path));
            app.call("mono.library-host-service", "setDirectories", json!({"paths":directories}))
        }
        Command::ScanStart => {
            let directories = app.call("mono.library-host-service","directories",json!({}))?;
            app.call("mono.library-host-service", "startScan", json!({"paths":directories}))
        }
        Command::ScanState { id } => Ok(json!({
            "outcome":app.call("mono.library-host-service", "scanResult", json!({"jobId":id}))?,
            "progress":app.call("mono.library-host-service", "scanState", json!({}))?,
        })),
        Command::LibraryHistory { limit } => {
            if !(1..=200).contains(&limit) { return Err("Limit must be between 1 and 200".into()); }
            let tracks = app.call("mono.library-host-service","recent",json!({}))?;
            Ok(json!(tracks.as_array().into_iter().flatten().take(limit).collect::<Vec<_>>()))
        }
        Command::Queue => call_queue(app, "readQueue", json!({})),
        Command::QueuePlay { position } => call_queue(app, "playQueueIndex", json!({"index":index(position)?})),
        Command::QueueMove { from, to } =>
            call_queue(app,"editPositions",json!({"from":index(from)?,"to":index(to)?})),
        Command::QueueRemove { position } =>
            call_queue(app,"editPositions",json!({"from":index(position)?,"to":null})),
        Command::QueueClear => call_queue(app,"editPositions",json!({"from":null,"to":null})),
        Command::QueueAdd { song, playlist: list, next } => {
            let tracks = match (song, list) {
                (Some(id), None) => vec![track(id)?],
                (None, Some(id)) => playlist(&id)?["tracks"].as_array().cloned().ok_or("Invalid playlist tracks")?,
                _ => return Err("Specify either a song or a playlist".into()),
            };
            let mut tracks=tracks.into_iter().map(queue_track).collect::<Vec<_>>();
            if next {
                tracks.reverse();
                for track in tracks { call_queue(app,"insertNext",json!({"track":track}))?; }
            } else {
                for batch in tracks.chunks(4096) { call_queue(app,"append",json!({"tracks":batch}))?; }
            }
            call_queue(app,"readQueue",json!({}))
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
            app.call("mono.audio-output-host-service", "setVolume", json!({"volume":f64::from(percent)/100.0})),
        Command::Volume { .. } => Err("Volume must be between 0 and 100".into()),
        Command::Seek { seconds } => playback(app, "seek", json!({"seconds":seconds})),
    }?;
    // CLI queue output has historically included song metadata, including in JSON mode.
    if result["sources"].is_array() {
        if let Some(entries) = result.get_mut("tracks").and_then(Value::as_array_mut) {
            let ids: Vec<_> = entries.iter().filter_map(Value::as_i64).collect();
            if !ids.is_empty() {
                let library=list()?;
                let tracks: std::collections::HashMap<_,_>=library.as_array().into_iter().flatten()
                    .filter_map(|track| track["id"].as_i64().map(|id|(id,track))).collect();
                for entry in entries {
                    if let Some(track)=entry.as_i64().and_then(|id|tracks.get(&id)) {
                        *entry=queue_track((*track).clone());
                    }
                }
            }
        }
    }
    Ok(result)
}

pub(crate) fn playback_summary(bar: &Value) -> Value {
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

fn downloads(app: &RemoteClient<'_>, method: &str, params: Value) -> Result<Value> {
    app.call("mono.download-host-service", method, params)
}

fn album_id(name: &str) -> String {
    use sha2::{Digest, Sha256};
    format!("album-{:x}", Sha256::digest(name.as_bytes()))
}

fn index(position: usize) -> Result<usize> {
    position.checked_sub(1).ok_or_else(|| "Positions start at 1".into())
}

// Map the public library track shape to the public queue track shape; no native backend dependency.
fn queue_track(track:Value)->Value {
    json!({"id":track["id"],"path":track["path"],"title":track["title"],"artist":track["artist"],
        "album":track["album"],"duration":track["duration"],"artwork":track["artwork"],
        "lyrics":track["lyrics"],"sourceId":track["sourceId"],"sourceName":track["sourceName"],
        "sourceProviderId":track["sourceProviderId"],"sourceRaw":track["sourceRaw"]})
}
fn play_track(app:&RemoteClient<'_>,track:Value)->Result<Value> {
    playback(app,"play",json!({"track":queue_track(track)}))
}
fn play_tracks(app:&RemoteClient<'_>,tracks:Vec<Value>,from:usize)->Result<Value> {
    let index=from.checked_sub(1).filter(|index|*index<tracks.len()).ok_or("Requested position is outside the song list")?;
    let source=tracks[index]["path"].clone();
    let queue=tracks.into_iter().map(queue_track).collect::<Vec<_>>();
    let mode=call_queue(app,"readQueue",json!({}))?["playbackMode"].clone();
    call_queue(app,"startQueue",json!({"tracks":queue,"requestedSource":source,"playbackMode":mode,"startPosition":0}))
}
fn call_queue(app: &RemoteClient<'_>, method: &str, params: Value) -> Result<Value> {
    app.call("mono.playback-queue-host-service", method, params)
}

fn playback(app: &RemoteClient<'_>, method: &str, params: Value) -> Result<Value> {
    app.call("mono.playback-host-service", method, params)
}
