use serde::Serialize;
use crate::models::Track;
use crate::plugin_host::library_remote::models::collections::TrackStatistics;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectorySnapshot {
    pub music_dirs: Vec<String>,
    pub music_dir: String,
    pub tracks: Vec<Track>,
    pub latest_added_tracks: Vec<Track>,
    pub statistics: TrackStatistics,
}

pub struct PreparedDirectories {pub expected:Option<Vec<String>>,pub previous:Vec<String>,pub next:Vec<String>}
