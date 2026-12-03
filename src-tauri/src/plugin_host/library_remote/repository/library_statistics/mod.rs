use std::collections::HashMap;

use crate::models::artist_names;
use crate::plugin_host::library_remote::models::collections::AlbumStatistics;
use crate::plugin_host::library_remote::models::collections::ArtistStatistics;
use crate::plugin_host::library_remote::models::collections::FolderStatistics;
use crate::plugin_host::library_remote::models::collections::LibraryStatistics;
use crate::models::Track;
use crate::plugin_host::library_remote::models::collections::TrackStatistics;



fn normalized_path(path: &str) -> String {
    path.replace('\\', "/")
        .trim_start_matches("//?/")
        .trim_end_matches('/')
        .to_lowercase()
}

use crate::plugin_host::library_remote::repository::library_search::matches_query;

fn total_seconds(tracks: &[Track]) -> u64 {
    TrackStatistics::from_tracks(tracks).total_seconds
}

fn group_albums(tracks: &[Track]) -> Vec<AlbumStatistics> {
    let mut groups: HashMap<&str, Vec<Track>> = HashMap::new();
    for track in tracks {
        if let Some(name) = track.album.as_deref().map(str::trim).filter(|name| !name.is_empty()) {
            groups.entry(name).or_default().push(track.clone());
        }
    }
    let mut albums: Vec<_> = groups.into_iter().map(|(name, tracks)| AlbumStatistics {
        name: name.to_owned(),
        count: tracks.len(),
        tracks,
    }).collect();
    albums.sort_unstable_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
    albums
}

pub(crate) fn build(tracks:Vec<Track>,directories:&[String],query:&str,unknown_artist:&str,order:impl FnOnce(String)->Result<Vec<(String,usize)>,String>)->Result<LibraryStatistics,String>{
    let query = query.trim().to_lowercase();
    let mut rows = Vec::new();
    for (index, track) in tracks.iter().enumerate().filter(|(_, track)| matches_query(track, &query)) {
        let mut names = artist_names(track.artist.as_deref().unwrap_or(""));
        if names.is_empty() { names.push(unknown_artist.to_string()); }
        for name in names {
            rows.push(serde_json::json!({"name":name,"index":index,"title":track.title}));
        }
    }
    let ordered=order(serde_json::to_string(&rows).map_err(|e|e.to_string())?)?;
    let mut artists: Vec<ArtistStatistics> = Vec::new();
    for row in ordered {
        let (name, index) = row;
        if artists.last().is_none_or(|group| group.name != name) {
            artists.push(ArtistStatistics { name, count: 0, total_seconds: 0, tracks: Vec::new() });
        }
        let group = artists.last_mut().unwrap();
        group.tracks.push(tracks[index].clone());
        group.count += 1;
    }
    for group in &mut artists { group.total_seconds = total_seconds(&group.tracks); }
    let mut folders = Vec::new();
    for path in directories {
        let prefix = format!("{}/", normalized_path(path));
        let folder_tracks: Vec<_> = tracks
            .iter()
            .filter(|track| normalized_path(&track.path).starts_with(&prefix))
            .cloned()
            .collect();
        if folder_tracks.is_empty() {
            continue;
        }
        let filtered_tracks: Vec<_> = folder_tracks
            .iter()
            .filter(|track| matches_query(track, &query))
            .cloned()
            .collect();
        let title = path
            .replace('\\', "/")
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or(path)
            .to_string();
        folders.push(FolderStatistics {
            path: path.clone(),
            title,
            count: folder_tracks.len(),
            total_seconds: total_seconds(&folder_tracks),
            tracks: folder_tracks,
            filtered_count: filtered_tracks.len(),
            filtered_total_seconds: total_seconds(&filtered_tracks),
            filtered_tracks,
        });
    }
    Ok(LibraryStatistics {
        albums: group_albums(&tracks),
        artist_count: artists.len(),
        artist_track_count: artists.iter().map(|group| group.count).sum(),
        artists,
        folder_track_count: folders.iter().map(|folder| folder.count).sum(),
        folders,
    })
}
