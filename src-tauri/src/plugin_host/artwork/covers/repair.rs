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
