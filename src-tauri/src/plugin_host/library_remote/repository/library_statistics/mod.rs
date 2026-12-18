use std::collections::HashMap;

use crate::models::artist_names;
use crate::plugin_host::library_remote::models::collections::AlbumStatistics;
use crate::plugin_host::library_remote::models::collections::ArtistStatistics;
use crate::plugin_host::library_remote::models::collections::FolderStatistics;
use crate::plugin_host::library_remote::models::collections::LibraryStatistics;
use crate::models::Track;
use crate::plugin_host::library_remote::models::collections::CoverReference;



pub(super) fn normalized_path(path: &str) -> String {
    path.replace('\\', "/")
        .trim_start_matches("//?/")
        .trim_end_matches('/')
        .to_lowercase()
}

use crate::plugin_host::library_remote::repository::library_search::matches_query;

fn group_albums(tracks: &[Track]) -> Vec<AlbumStatistics> {
    let mut groups: HashMap<&str, AlbumStatistics> = HashMap::new();
    for track in tracks {
        if let Some(name) = track.album.as_deref().map(str::trim).filter(|name| !name.is_empty()) {
            let group = groups.entry(name).or_insert_with(|| AlbumStatistics {
                name: name.to_owned(), count: 0, cover: track.into(),
            });
            group.count += 1;
        }
    }
    let mut albums: Vec<_> = groups.into_values().collect();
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
            let unknown = artist_names(tracks[index].artist.as_deref().unwrap_or_default()).is_empty();
            // ARTIST_ORDER uses the same title order and tie-breaker as the artist track list.
            artists.push(ArtistStatistics { name, unknown, count: 0, total_seconds: 0, cover: (&tracks[index]).into() });
        }
        let group = artists.last_mut().unwrap();
        group.total_seconds += tracks[index].duration.unwrap_or_default();
        group.count += 1;
    }
    let folders = folder_summaries(&tracks, directories);
    Ok(LibraryStatistics {
        albums: group_albums(&tracks),
        artist_count: artists.len(),
        artist_track_count: artists.iter().map(|group| group.count).sum(),
        artists,
        folder_track_count: folders.iter().map(|folder| folder.count).sum(),
        folders,
    })
}

pub(super) fn folder_summaries(tracks: &[Track], directories: &[String]) -> Vec<FolderStatistics> {
    let mut folders = Vec::new();
    for path in directories {
        let prefix = format!("{}/", normalized_path(path));
        let mut count = 0;
        let mut total_seconds = 0u64;
        let mut covers = Vec::new();
        for track in tracks.iter().filter(|track| normalized_path(&track.path).starts_with(&prefix)) {
            count += 1;
            total_seconds = total_seconds.saturating_add(track.duration.unwrap_or_default());
            if covers.len() < 4 {
                covers.push(CoverReference::from(track));
            }
        }
        if count == 0 {
            continue;
        }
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
            count,
            total_seconds,
            covers,
        });
    }
    folders
}
