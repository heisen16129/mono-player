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

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage};

    #[test]
    fn replacing_a_sidecar_at_the_same_path_changes_the_fingerprint() {
        let root = std::env::temp_dir().join(format!("mono-scan-cover-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let audio = root.join("song.wav");
        let wav = b"RIFF\x26\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x80\x3e\0\0\x02\0\x10\0data\x02\0\0\0\0\0";
        std::fs::write(&audio, wav).unwrap();
        let track: Track = serde_json::from_value(serde_json::json!({
            "id": 0, "path": audio, "title": "Song"
        })).unwrap();
        let cover = root.join("song.png");
        RgbImage::from_pixel(2, 2, Rgb([255, 0, 0])).save(&cover).unwrap();
        let first = prepare(track.clone(), &root, Ok(None));
        assert!(first.fingerprint.is_some());
        let cache = crate::plugin_host::cache_host_service::files::mono_cache_dir(&root);
        let originals = cache.join("cover-originals");
        assert!(!originals.exists());
        assert!(crate::plugin_host::cache_host_service::files::read_lease(&originals.join("old.jpg")).is_err());
        assert!(!originals.exists());
        let thumbnail = cache.join("cover-thumbnails").join(format!(
            "{}.jpg", crate::plugin_host::artwork::covers::cover_cache_key(Path::new(&track.path))
        ));
        assert_eq!(image::open(&thumbnail).unwrap().width(), 96);
        std::fs::remove_file(&thumbnail).unwrap();
        assert_eq!(first.fingerprint, prepare(track.clone(), &root, Ok(None)).fingerprint);
        RgbImage::from_pixel(2, 2, Rgb([0, 0, 255])).save(&cover).unwrap();
        let second = prepare(track.clone(), &root, Ok(None));
        assert!(second.fingerprint.is_some());
        assert_ne!(first.fingerprint, second.fingerprint);
        assert_ne!(first.track.artwork, second.track.artwork);
        std::fs::write(&cover, b"invalid image").unwrap();
        assert!(prepare(track, &root, Ok(None)).fingerprint.is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
}
