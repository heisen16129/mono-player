//! Client-only CLI commands; never transmitted to the host.
use serde::{Deserialize, Serialize};
#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "command", rename_all = "snake_case", deny_unknown_fields)]
pub enum Command {
    Plugins { operation: PluginAction },
    Status,
    Stop,
    WebStart { port:u16, open:bool },
    WebStop,
    WebStatus,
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
pub enum DownloadAction { Pause, Resume, Retry, Cancel }


#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum PluginAction {
    List,
    Install { path: String },
    Enable { id: String, grants: Vec<String>, grant_all: bool },
    Disable { id: String },
    Uninstall { id: String },
}


