use serde::Serialize;
use crate::models::Track;
use crate::plugin_host::library_remote::models::collections::TrackStatistics;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DirectorySnapshot {
    pub(crate) music_dirs: Vec<String>,
    pub(crate) music_dir: String,
    pub(crate) tracks: Vec<Track>,
    pub(crate) latest_added_tracks: Vec<Track>,
    pub(crate) statistics: TrackStatistics,
}

pub(crate) struct PreparedDirectories {pub(crate) expected:Option<Vec<String>>,pub(crate) previous:Vec<String>,pub(crate) next:Vec<String>}
