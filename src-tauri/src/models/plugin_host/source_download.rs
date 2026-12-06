use crate::models::{Track,TrackLyrics};
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct DownloadMusic {
 #[serde(default)] pub use_playback_source:bool,
 pub source_id:Option<String>,pub track_id:Option<String>,pub url:Option<String>,pub title:Option<String>,pub download_dir:Option<String>,
 pub quality_id:Option<String>,pub lyric_format:Option<String>,pub track_lyrics:Option<TrackLyrics>,pub track:Option<Track>,pub quality_fallback:Option<String>,
}
