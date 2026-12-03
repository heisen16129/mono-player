use crate::models::Track;
use std::path::Path;

pub(crate) fn normalized_music_dir(root: &Path) -> String {
    normalized_track_path(&root.to_string_lossy())
        .trim_end_matches('/')
        .to_string()
}

pub(crate) fn normalized_track_path(path: &str) -> String {
    path.replace('\\', "/")
        .trim_start_matches("//?/")
        .to_ascii_lowercase()
}

pub(crate) fn track_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Track> {
    Ok(Track {
        id: row.get(0)?,
        path: row.get(1)?,
        title: row.get(2)?,
        artist: row.get(3)?,
        album: row.get(4)?,
        duration: row.get(5)?,
        added_at: row.get(6)?,
        scan_id: row.get(7)?,
        year: None,
        genre: None,
        track_number: None,
        artwork: row.get(8)?,
        last_played_at: row.get(9)?,
        associated_artwork: None,
        lyrics: None,
        associated_lyrics: None,
        source_id: None,
        source_name: None,
        source_provider_id: None,
        source_raw: None,
    })
}





#[cfg(test)]
mod tests {
    use super::normalized_track_path;
    #[test]
    fn windows_path_forms_share_identity() {
        assert_eq!(normalized_track_path(r"\\?\D:\Music\song.flac"), normalized_track_path("d:/music/song.flac"));
        assert_ne!(normalized_track_path("d:/music/a.flac"), normalized_track_path("d:/music/b.flac"));
    }
}
