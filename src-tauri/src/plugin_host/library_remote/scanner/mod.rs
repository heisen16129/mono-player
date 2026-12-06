mod fingerprint;
pub(crate) mod worker;
pub(crate) mod batch;
pub(crate) mod jobs;
use crate::models::Track;
use crate::plugin_host::artwork::covers::embedded_cover;
use crate::plugin_host::track_info_remote::metadata::read_tagged_file;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::prelude::Accessor;
use std::path::Path;
use crate::plugin_host::storage_files::{TaskFiles,local as file_storage};

const SCAN_CONCURRENCY: usize = 6;

pub(crate) fn scan_music_dir_entries(
    root: &Path,
    cache_root: &Path,
    mut on_track: impl FnMut(crate::models::sqlite_domain::ScannedTrack) -> Result<(), String>,
) -> Result<usize, String> {
    use std::sync::{atomic::{AtomicUsize, Ordering}, mpsc::sync_channel};

    let mut paths = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let files = TaskFiles::read_scope(root.to_path_buf()).map_err(|error| error.to_string())?;
    files.walk_files(|path| {
        if is_audio_file(path) {
            let key = super::repository::track_mapping::normalized_track_path(&path.to_string_lossy());
            if seen.insert(key) {
                if paths.len() >= 100_000 {
                    return Err("Scan directory exceeds 100000 tracks".into());
                }
                paths.push(path.to_path_buf());
            }
        }
        Ok(())
    })?;
    let count = paths.len();
    let next = AtomicUsize::new(0);
    std::thread::scope(|scope| {
        let (send, receive) = sync_channel(SCAN_CONCURRENCY);
        for _ in 0..count.min(SCAN_CONCURRENCY) {
            let send = send.clone();
            let paths = &paths;
            let next = &next;
            scope.spawn(move || {
                while let Some(path) = paths.get(next.fetch_add(1, Ordering::Relaxed)) {
                    let (mut track, embedded) = match file_storage::native_read(path, |path| read_tagged_file(path, "scan-track")) {
                        Ok(tagged) => (read_track_metadata(path, &tagged), Ok(embedded_cover(&tagged))),
                        Err(error) => (fallback_track_metadata(path), Err(error)),
                    };
                    if track.duration.is_none() {
                        track.duration = read_audio_duration(path);
                    }
                    let track = fingerprint::prepare(track, cache_root, embedded);
                    if send.send(track).is_err() { break; }
                }
            });
        }
        drop(send);
        for track in receive {
            on_track(track)?;
        }
        Ok::<_, String>(())
    })?;
    Ok(count)
}

fn read_track_metadata(path: &Path, tagged_file: &lofty::file::TaggedFile) -> Track {
    let tag = tagged_file
        .primary_tag()
        .or_else(|| tagged_file.first_tag());
    let fallback_title = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("Unknown Title")
        .to_string();

    let title = tag
        .and_then(|tag| tag.title())
        .map(|value| value.to_string())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(fallback_title);

    let artist = tag
        .and_then(|tag| tag.artist())
        .map(|value| value.to_string())
        .filter(|value| !value.trim().is_empty());

    let album = tag
        .and_then(|tag| tag.album())
        .map(|value| value.to_string())
        .filter(|value| !value.trim().is_empty());

    let tagged_duration = tagged_file.properties().duration().as_secs();

    Track {
        id: 0,
        path: path.to_string_lossy().to_string(),
        title,
        artist,
        album,
        duration: Some(tagged_duration)
            .filter(|duration| *duration > 0),
        added_at: None,
        scan_id: None,
        last_played_at: None,
        year: None,
        genre: None,
        track_number: None,
        artwork: None,
        associated_artwork: None,
        lyrics: None,
        associated_lyrics: None,
        source_id: None,
        source_name: None,
        source_provider_id: None,
        source_raw: None,
    }
}

fn fallback_track_metadata(path: &Path) -> Track {
    let fallback_title = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("Unknown Title")
        .trim()
        .to_string();
    let (title, artist) = fallback_title
        .split_once(" - ")
        .map(|(title, artist)| (title.trim().to_string(), Some(artist.trim().to_string())))
        .unwrap_or((fallback_title, None));

    Track {
        id: 0,
        path: path.to_string_lossy().to_string(),
        title: if title.is_empty() {
            "Unknown Title".to_string()
        } else {
            title
        },
        artist: artist.filter(|value| !value.is_empty()),
        album: None,
        duration: None,
        added_at: None,
        scan_id: None,
        last_played_at: None,
        year: None,
        genre: None,
        track_number: None,
        artwork: None,
        associated_artwork: None,
        lyrics: None,
        associated_lyrics: None,
        source_id: None,
        source_name: None,
        source_provider_id: None,
        source_raw: None,
    }
}

fn read_audio_duration(path: &Path) -> Option<u64> {
    file_storage::native_read(path,|path|crate::plugin_host::track_info_remote::metadata_io::read_track_duration_seconds(path)).ok()
}

pub(crate) fn is_audio_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            matches!(
                extension.to_ascii_lowercase().as_str(),
                "mp3" | "flac" | "wav" | "ogg" | "m4a" | "aac" | "opus" | "aiff"
            )
        })
        .unwrap_or(false)
}

pub(crate) mod watch;
