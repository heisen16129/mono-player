use crate::models::{sqlite_domain::ScannedTrack, Track};
use crate::plugin_host::artwork::covers::scan_cover_in;
use crate::plugin_host::artwork::models::CoverImage;
use crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path;
use sha2::{Digest, Sha256};
use std::path::Path;

pub(super) fn prepare(mut track: Track, cache_root: &Path, embedded: Result<Option<CoverImage>, String>) -> ScannedTrack {
    let fingerprint = match scan_cover_in(cache_root, Path::new(&track.path), embedded) {
        Ok(cover) => {
            let (artwork, digest) = cover
                .map(|(url, digest)| (Some(url), Some(digest)))
                .unwrap_or_default();
            track.artwork = artwork;
            let input = serde_json::json!([
                1, normalized_track_path(&track.path), track.title, track.artist,
                track.album, track.duration, digest
            ]);
            Some(format!("{:x}", Sha256::digest(input.to_string().as_bytes())))
        }
        Err(_) => None,
    };
    ScannedTrack { track, fingerprint }
}
