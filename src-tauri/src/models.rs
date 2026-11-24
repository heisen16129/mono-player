pub(crate) mod scan;
pub(crate) mod library_api;
pub(crate) mod storage_memory;
// Native declarations shared by the SQLite executor and compiled adapters.
#[allow(dead_code)]
pub(crate) mod sqlite_domain;
mod lyrics;
pub(crate) use lyrics::{LyricLine, LyricWord, TrackLyrics, TrackLyricVariant};
pub(crate) mod library_directories;
pub(crate) mod plugin_host;
pub(crate) mod custom_theme;
pub(crate) mod download_record;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Favorite {
    pub(crate) id: i64,
    pub(crate) identity_key: String,
    pub(crate) track: Track,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Track {
    pub(crate) id: i64,
    pub(crate) path: String,
    pub(crate) title: String,
    #[serde(
        default,
        deserialize_with = "deserialize_artist_string",
        serialize_with = "serialize_artist_names"
    )]
    pub(crate) artist: Option<String>,
    pub(crate) album: Option<String>,
    #[serde(default, deserialize_with = "deserialize_track_duration")]
    pub(crate) duration: Option<u64>,
    #[serde(rename = "addedAt")]
    pub(crate) added_at: Option<String>,
    #[serde(rename = "lastPlayedAt")]
    pub(crate) last_played_at: Option<i64>,
    #[serde(rename = "scanId")]
    pub(crate) scan_id: Option<String>,
    pub(crate) year: Option<u32>,
    pub(crate) genre: Option<String>,
    #[serde(rename = "trackNumber")]
    pub(crate) track_number: Option<u32>,
    #[serde(serialize_with = "crate::covers::display::serialize")]
    pub(crate) artwork: Option<String>,
    #[serde(rename = "associatedArtwork", skip_serializing_if = "Option::is_none")]
    #[serde(serialize_with = "crate::covers::display::serialize")]
    pub(crate) associated_artwork: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) lyrics: Option<TrackLyrics>,
    #[serde(rename = "associatedLyrics", skip_serializing_if = "Option::is_none")]
    pub(crate) associated_lyrics: Option<TrackLyrics>,
    #[serde(rename = "sourceId")]
    pub(crate) source_id: Option<String>,
    #[serde(rename = "sourceName")]
    pub(crate) source_name: Option<String>,
    #[serde(rename = "sourceProviderId")]
    pub(crate) source_provider_id: Option<String>,
    #[serde(rename = "sourceRaw")]
    pub(crate) source_raw: Option<serde_json::Value>,
}

fn deserialize_track_duration<'de, D>(deserializer: D) -> Result<Option<u64>, D::Error>
where
    D: Deserializer<'de>,
{
    let Some(number) = Option::<serde_json::Number>::deserialize(deserializer)? else {
        return Ok(None);
    };
    if let Some(seconds) = number.as_u64() {
        return Ok(Some(seconds));
    }
    match number.as_f64() {
        Some(seconds) if seconds.is_finite() && seconds >= 0.0 && seconds < u64::MAX as f64 => {
            Ok(Some(seconds.trunc() as u64))
        }
        _ => Err(serde::de::Error::custom("expected non-negative duration in seconds")),
    }
}

pub(crate) fn deserialize_artist_string<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(normalize_artist_value(value.as_ref()))
}

pub(crate) fn serialize_artist_names<S>(
    artist: &Option<String>,
    serializer: S,
) -> Result<S::Ok, S::Error>
where
    S: Serializer,
{
    let names = artist.as_deref().map(artist_names).unwrap_or_default();
    names.serialize(serializer)
}

pub(crate) fn artist_names(value: &str) -> Vec<String> {
    value
        .split(is_artist_separator)
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .collect()
}

fn is_artist_separator(character: char) -> bool {
    matches!(character, '/' | ',' | '&' | ';' | '|' | '_')
        || matches!(character as u32, 0x3001 | 0xFF0C | 0xFF1B)
}

fn normalize_artist_value(value: Option<&serde_json::Value>) -> Option<String> {
    match value? {
        serde_json::Value::String(artist) => non_empty_artist(artist),
        serde_json::Value::Array(artists) => {
            let names = artists
                .iter()
                .filter_map(|artist| artist.as_str())
                .filter_map(non_empty_artist)
                .collect::<Vec<_>>();
            (!names.is_empty()).then(|| names.join(" & "))
        }
        _ => None,
    }
}

fn non_empty_artist(value: &str) -> Option<String> {
    let value = value.trim();
    if value.is_empty() {
        None
    } else {
        Some(value.to_string())
    }
}

#[derive(Debug, Serialize)]
pub(crate) struct CoverImage {
    pub(crate) mime_type: String,
    pub(crate) data: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub(crate) struct WallpaperThemeColor {
    pub(crate) r: u8,
    pub(crate) g: u8,
    pub(crate) b: u8,
    pub(crate) path: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub(crate) struct SystemThemeState {
    pub(crate) mode: String,
    #[serde(rename = "appsUseLightTheme")]
    pub(crate) apps_use_light_theme: bool,
    #[serde(rename = "systemUsesLightTheme")]
    pub(crate) system_uses_light_theme: bool,
    #[serde(rename = "wallpaperColor")]
    pub(crate) wallpaper_color: Option<WallpaperThemeColor>,
}



#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UserPlaylist {
    pub(crate) statistics: TrackStatistics,
    pub(crate) id: String,
    pub(crate) name: String,
    #[serde(serialize_with = "crate::covers::display::serialize")]
    pub(crate) cover: Option<String>,
    pub(crate) track_ids: Vec<i64>,
    pub(crate) tracks: Vec<Track>,
    pub(crate) created_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ArtistStatistics {
    pub(crate) name: String,
    pub(crate) count: usize,
    pub(crate) total_seconds: u64,
    pub(crate) tracks: Vec<Track>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AlbumStatistics {
    pub(crate) name: String,
    pub(crate) count: usize,
    pub(crate) tracks: Vec<Track>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FolderStatistics {
    pub(crate) path: String,
    pub(crate) title: String,
    pub(crate) count: usize,
    pub(crate) total_seconds: u64,
    pub(crate) tracks: Vec<Track>,
    pub(crate) filtered_count: usize,
    pub(crate) filtered_total_seconds: u64,
    pub(crate) filtered_tracks: Vec<Track>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LibraryStatistics {
    pub(crate) albums: Vec<AlbumStatistics>,
    pub(crate) artists: Vec<ArtistStatistics>,
    pub(crate) artist_count: usize,
    pub(crate) artist_track_count: usize,
    pub(crate) folders: Vec<FolderStatistics>,
    pub(crate) folder_track_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LibrarySearchResult {
    pub(crate) statistics: LibraryListStatistics,
    pub(crate) totals: LibraryListStatistics,
    pub(crate) tracks: Vec<Track>,
    pub(crate) latest_added_tracks: Vec<Track>,
    pub(crate) recent_played_tracks: Vec<Track>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TrackStatistics {
    pub(crate) count: usize,
    pub(crate) total_seconds: u64,
}

impl TrackStatistics {
    pub(crate) fn from_tracks<'a>(tracks: impl IntoIterator<Item = &'a Track>) -> Self {
        tracks.into_iter().fold(Self::default(), |mut result, track| {
            result.count += 1;
            result.total_seconds = result.total_seconds.saturating_add(track.duration.unwrap_or(0));
            result
        })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LibraryListStatistics {
    pub(crate) tracks: TrackStatistics,
    pub(crate) latest_added_tracks: TrackStatistics,
    pub(crate) recent_played_tracks: TrackStatistics,
}

#[derive(Serialize)]
pub(crate) struct FavoriteList {
    pub(crate) items: Vec<Favorite>,
    pub(crate) statistics: TrackStatistics,
}

impl From<Vec<Favorite>> for FavoriteList {
    fn from(items: Vec<Favorite>) -> Self {
        let statistics = TrackStatistics::from_tracks(items.iter().map(|item| &item.track));
        Self { items, statistics }
    }
}
