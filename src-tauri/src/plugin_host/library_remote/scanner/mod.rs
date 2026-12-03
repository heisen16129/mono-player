mod metadata_cache;
pub(crate) mod worker;
pub(crate) mod batch;
pub(crate) mod jobs;
use crate::models::Track;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::prelude::Accessor;
use std::path::Path;
use crate::plugin_host::storage_files::{TaskFiles,local as file_storage};

pub(crate) fn scan_music_dir_entries<F>(root: &Path, mut on_track: F) -> Result<usize, String>
where
    F: FnMut(Track) -> Result<(), String>,
{
    let mut count = 0;
    let mut seen=std::collections::HashSet::new();
    let files=TaskFiles::read_scope(root.to_path_buf()).map_err(|error|error.to_string())?;
    files.walk_files(|path|{
        if is_audio_file(path){
            seen.insert(path.to_path_buf());
            let track=metadata_cache::read(path);
            on_track(track)?;count+=1;
        }
        Ok::<_,String>(())
    })?;
    metadata_cache::prune(root,&seen);
    Ok(count)
}

fn read_track_metadata(path: &Path) -> Result<Track, String> {
    let tagged_file = file_storage::native_read(path,|path|crate::plugin_host::track_info_remote::metadata::read_tagged_file(path,"scan-track"))?;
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

    Ok(Track {
        id: 0,
        path: path.to_string_lossy().to_string(),
        title,
        artist,
        album,
        duration: Some(tagged_duration)
            .filter(|duration| *duration > 0)
            .or_else(|| read_audio_duration(path)),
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
    })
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
        duration: read_audio_duration(path),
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
