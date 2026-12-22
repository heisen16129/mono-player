use crate::models::artist_names;
use crate::plugin_host::library_remote::models::collections::LibraryListStatistics;
use crate::plugin_host::library_remote::models::collections::LibrarySearchResult;
use crate::models::Track;
use crate::plugin_host::library_remote::models::collections::TrackStatistics;


pub(crate) fn matches_query(track: &Track, query: &str) -> bool {
    matches_metadata(&track.title, track.artist.as_deref(), track.album.as_deref(), query)
}

pub(super) fn matches_metadata(title: &str, artist: Option<&str>, album: Option<&str>, query: &str) -> bool {
    query.is_empty()
        || title.to_lowercase().contains(query)
        || artist_names(artist.unwrap_or(""))
            .join(" & ")
            .to_lowercase()
            .contains(query)
        || album.unwrap_or("").to_lowercase().contains(query)
}


pub(crate) fn from_lists(mut tracks:Vec<Track>,mut latest_added_tracks:Vec<Track>,mut recent_played_tracks:Vec<Track>,query:&str)->LibrarySearchResult {
    let query=query.trim().to_lowercase();
    let totals = LibraryListStatistics {
        tracks: TrackStatistics::from_tracks(&tracks),
        latest_added_tracks: TrackStatistics::from_tracks(&latest_added_tracks),
        recent_played_tracks: TrackStatistics::from_tracks(&recent_played_tracks),
    };
    for list in [
        &mut tracks,
        &mut latest_added_tracks,
        &mut recent_played_tracks,
    ] {
        list.retain(|track| matches_query(track, &query));
    }
    let statistics = LibraryListStatistics {
        tracks: TrackStatistics::from_tracks(&tracks),
        latest_added_tracks: TrackStatistics::from_tracks(&latest_added_tracks),
        recent_played_tracks: TrackStatistics::from_tracks(&recent_played_tracks),
    };
    LibrarySearchResult {
        tracks,
        latest_added_tracks,
        recent_played_tracks,
        statistics,
        totals,
    }
}


