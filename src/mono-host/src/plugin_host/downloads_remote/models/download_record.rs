use serde::{Deserialize, Serialize};
use crate::plugin_host::downloads_remote::downloads::DownloadTrackRequest;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRecord {
    pub id: String,
    #[serde(default)]
    pub generation: Option<String>,
    pub title: String,
    #[serde(default, deserialize_with = "crate::models::deserialize_artist_string", serialize_with = "crate::models::serialize_artist_names")]
    pub artist: Option<String>,
    pub album: Option<String>,
    #[serde(default, deserialize_with = "crate::models::deserialize_track_duration")]
    pub duration: Option<u64>,
    pub source_name: String,
    pub source_id: String,
    #[serde(serialize_with = "crate::cover_display::serialize")]
    pub artwork: Option<String>,
    pub status: String,
    pub progress: u8,
    pub created_at: i64,
    #[serde(default, deserialize_with = "read_saved_request")]
    pub download_request: Option<DownloadTrackRequest>,
    pub file_path: Option<String>,
    pub lyrics_path: Option<String>,
    pub error: Option<String>,
}

// Stored history may contain retired execution metadata; it is never authority
// for a new call. Keep the live DownloadTrackRequest contract strict.
fn read_saved_request<'de,D:serde::Deserializer<'de>>(deserializer:D)->Result<Option<DownloadTrackRequest>,D::Error>{
    let value=Option::<serde_json::Value>::deserialize(deserializer)?;
    value.map(|mut value|{
        if let Some(fields)=value.as_object_mut(){fields.remove("plugins");}
        serde_json::from_value(value).map_err(serde::de::Error::custom)
    }).transpose()
}


pub struct DownloadRecordIdentity {
    pub run:Option<String>,
    pub generation:Option<String>,
    pub status:String,
    pub file_path:Option<String>,
}

#[derive(Clone)]
pub struct DownloadControlTarget {pub id:String,pub run:String}
#[derive(Clone)]
pub struct DownloadClearTarget {pub id:String,pub generation:Option<String>,pub run:Option<String>}
#[derive(Clone)]
pub struct DownloadDeleteTarget {pub item:DownloadRecord}
#[derive(Clone)]
pub struct DownloadRevealTarget {pub id:String,pub generation:Option<String>,pub stored_path:String,pub path:std::path::PathBuf}
#[derive(Clone)]
pub struct DownloadEnqueueTarget {pub item:DownloadRecord,pub expected:Option<(Option<String>,String)>}
pub enum PreparedDownload {Existing(String),New(DownloadEnqueueTarget)}
#[derive(Clone)]
pub struct DownloadRetryTarget {pub item:DownloadRecord}
pub enum DownloadAdmission {New{target:DownloadEnqueueTarget,run:String},Retry{target:DownloadRetryTarget,run:String}}
impl DownloadAdmission {pub fn run(&self)->&str{match self{Self::New{run,..}|Self::Retry{run,..}=>run}}}
#[derive(Clone,Copy)]
pub enum DownloadControlAction {Pause,Resume}
impl DownloadControlAction {
    pub fn worker_action(self)->&'static str{match self{Self::Pause=>"pause",Self::Resume=>"resume"}}
    pub fn states(self)->(&'static str,&'static str){match self{Self::Pause=>("downloading","paused"),Self::Resume=>("paused","downloading")}}
}
