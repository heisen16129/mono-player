use serde::Serialize;
use crate::models::Track;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Favorite {
    pub id: i64,
    pub identity_key: String,
    pub track: Track,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserPlaylist {
    pub statistics: TrackStatistics,
    pub id: String,
    pub name: String,
    #[serde(serialize_with = "crate::cover_display::serialize")]
    pub cover: Option<String>,
    pub track_ids: Vec<i64>,
    pub tracks: Vec<Track>,
    pub created_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistStatistics {
    pub unknown: bool,
    pub name: String,
    pub count: usize,
    pub total_seconds: u64,
    pub cover: CoverReference,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverReference {
    pub id: i64,
    #[serde(serialize_with = "crate::cover_display::serialize")]
    pub artwork: Option<String>,
}

impl From<&Track> for CoverReference {
    fn from(track: &Track) -> Self {
        Self { id: track.id, artwork: track.artwork.clone() }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumStatistics {
    pub name: String,
    pub count: usize,
    pub cover: CoverReference,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderStatistics {
    pub path: String,
    pub title: String,
    pub count: usize,
    pub total_seconds: u64,
    pub covers: Vec<CoverReference>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStatistics {
    pub albums: Vec<AlbumStatistics>,
    pub artists: Vec<ArtistStatistics>,
    pub artist_count: usize,
    pub artist_track_count: usize,
    pub folders: Vec<FolderStatistics>,
    pub folder_track_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySearchResult {
    pub statistics: LibraryListStatistics,
    pub totals: LibraryListStatistics,
    pub tracks: Vec<Track>,
    pub latest_added_tracks: Vec<Track>,
    pub recent_played_tracks: Vec<Track>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackStatistics {
    pub count: usize,
    pub total_seconds: u64,
}

impl TrackStatistics {
    pub fn from_tracks<'a>(tracks: impl IntoIterator<Item = &'a Track>) -> Self {
        tracks.into_iter().fold(Self::default(), |mut result, track| {
            result.count += 1;
            result.total_seconds = result.total_seconds.saturating_add(track.duration.unwrap_or(0));
            result
        })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryListStatistics {
    pub tracks: TrackStatistics,
    pub latest_added_tracks: TrackStatistics,
    pub recent_played_tracks: TrackStatistics,
}

#[derive(Serialize)]
pub struct FavoriteList {
    pub items: Vec<Favorite>,
    pub statistics: TrackStatistics,
}

impl From<Vec<Favorite>> for FavoriteList {
    fn from(items: Vec<Favorite>) -> Self {
        let statistics = TrackStatistics::from_tracks(items.iter().map(|item| &item.track));
        Self { items, statistics }
    }
}
