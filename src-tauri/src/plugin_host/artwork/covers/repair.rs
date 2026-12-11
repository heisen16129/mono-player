use super::{cache_versioned, cover_cache_key, file_storage, read_cover_uncached};
use std::{path::Path, sync::Mutex};

fn cached_url(path: &Path) -> Option<String> {
    let bytes = super::cache::get_cover(path).ok()?;
    let digest = bytes.strip_prefix(super::DIGEST_HEADER)?.get(..32)?;
    let version = u64::from_be_bytes(digest[..8].try_into().ok()?);
    Some(super::display::versioned(
        &super::cover_asset_url(path),
        version,
    ))
}

// Bound synchronization state independently of library size. Waiters recheck the
// file after the first request has finished writing it.
static REPAIRS: [Mutex<()>; 64] = [const { Mutex::new(()) }; 64];

pub(in crate::plugin_host::artwork) fn recover(
    cache: &Path,
    audio: &Path,
    requested: &Path,
    original: bool,
) -> (Option<String>, Option<Vec<u8>>) {
    let key = cover_cache_key(audio);
    let slot = usize::from_str_radix(&key[..2], 16).unwrap() % REPAIRS.len();
    let _guard = REPAIRS[slot].lock().unwrap_or_else(|e| e.into_inner());
    let missing = !file_storage::is_file(requested);
    if !missing && !original {
        return (None, None);
    }
    if missing && !original {
        let current = requested.with_file_name(format!("{key}.jpg"));
        if current != requested {
            if let Some(url) = cached_url(&current) {
                return (Some(url), None);
            }
        }
    }
    let Some(cover) = read_cover_uncached(audio).ok().flatten() else {
        return (None, None);
    };
    let url = if missing && file_storage::is_file(audio) && cover_cache_key(audio) == key {
        cache_versioned(cache, audio, &cover)
            .ok()
            .map(|(url, _)| url)
    } else {
        None
    };
    let bytes =
        ((original || url.is_none()) && cover.data.len() <= 32 * 1024 * 1024).then_some(cover.data);
    (url, bytes)
}

#[cfg(test)]
mod tests {
    use super::super::{cover_thumbnail_cache_path, scan_cover_in};
    use super::*;
    use std::fs;

    #[test]
    fn deleted_thumbnail_is_rebuilt_once_and_stale_names_reuse_it() {
        let root = std::env::temp_dir().join(format!("mono-repair-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let audio = root.join("fixture.flac");
        fs::write(&audio, []).unwrap();
        let sidecar = audio.with_extension("png");
        image::RgbImage::new(8, 8).save(&sidecar).unwrap();
        let (expected, _) = scan_cover_in(&root, &audio, Ok(None)).unwrap().unwrap();
        let path = cover_thumbnail_cache_path(&root, &audio).unwrap();
        let jpeg = fs::read(&path).unwrap();
        fs::remove_file(&path).unwrap();
        std::thread::scope(|scope| {
            let jobs: Vec<_> = (0..6)
                .map(|_| scope.spawn(|| recover(&root, &audio, &path, false)))
                .collect();
            let results: Vec<_> = jobs.into_iter().map(|job| job.join().unwrap()).collect();
            assert_eq!(
                results
                    .iter()
                    .filter_map(|r| r.0.as_ref())
                    .collect::<Vec<_>>(),
                [&expected]
            );
            assert!(results.iter().all(|r| r.1.is_none()));
        });
        assert_eq!(fs::read(&path).unwrap(), jpeg);
        fs::remove_file(&path).unwrap();
        // A file in place of the cache directory forces a write failure.
        let blocked = root.join("blocked");
        fs::write(&blocked, []).unwrap();
        let missing = blocked.join("mono-cache/cover-thumbnails/missing.jpg");
        assert_eq!(
            recover(&blocked, &audio, &missing, false),
            (None, Some(fs::read(&sidecar).unwrap()))
        );
        let (url, hd) = recover(&root, &audio, &path, true);
        assert_eq!(hd.unwrap(), fs::read(&sidecar).unwrap());
        assert_eq!(url.as_ref(), Some(&expected));
        fs::remove_file(&sidecar).unwrap();
        assert_eq!(
            recover(&root, &audio, &path.with_file_name("stale.jpg"), false),
            (Some(expected), None)
        );
        fs::remove_file(&path).unwrap();
        assert_eq!(recover(&root, &audio, &path, false), (None, None));
        fs::remove_dir_all(root).unwrap();
    }
}
