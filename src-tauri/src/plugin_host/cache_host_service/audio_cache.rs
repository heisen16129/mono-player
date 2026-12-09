use crate::plugin_host::{playback_remote::audio::OnlineAudioCacheIdentity, storage_files::{local as fs, LocalFile}};
use serde::{Deserialize, Serialize};
use std::{collections::hash_map::DefaultHasher, hash::{Hash, Hasher}, path::{Path, PathBuf}, time::{Duration, SystemTime, UNIX_EPOCH}};

const CACHE_FILE_PREFIX: &str = "mono-stream-";
const CACHE_FILE_EXTENSION: &str = "audio";
const REUSABLE_CACHE_TRACKS_DIR: &str = "tracks";
const REUSABLE_CACHE_METADATA_DIR: &str = "metadata";
const REUSABLE_CACHE_METADATA_VERSION: u64 = 1;

#[derive(Clone)]
pub(crate) struct ReusableAudioCacheTarget {
    identity: OnlineAudioCacheIdentity,
    cache_key: String,
    audio_path: PathBuf,
    metadata_path: PathBuf,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReusableAudioCacheMetadata {
    version: u64,
    cache_key: String,
    provider_id: String,
    track_id: String,
    quality: String,
    #[serde(default)]
    actual_quality: Option<String>,
    url: String,
    content_length: Option<u64>,
    completed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    audio_file: Option<String>,
    created_at: u64,
    last_accessed_at: u64,
}

fn create_cache_file_path(cache_dir: &PathBuf, url: &str) -> PathBuf {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let mut hasher = DefaultHasher::new();
    url.hash(&mut hasher);
    timestamp.hash(&mut hasher);
    let name = format!(
        "{}{:x}-{}-{}.{}",
        CACHE_FILE_PREFIX,
        hasher.finish(),
        timestamp,
        uuid::Uuid::new_v4(),
        CACHE_FILE_EXTENSION
    );
    cache_dir.join(name)
}

pub(crate) fn target(
    cache_dir: &PathBuf,
    identity: OnlineAudioCacheIdentity,
) -> Option<ReusableAudioCacheTarget> {
    let provider_id = identity.provider_id.trim().to_string();
    let track_id = identity.track_id.trim().to_string();
    let quality = identity.quality.trim().to_string();
    if provider_id.is_empty() || track_id.is_empty() || quality.is_empty() {
        return None;
    }
    let identity = OnlineAudioCacheIdentity {
        provider_id,
        track_id,
        quality,
        actual_quality: identity.actual_quality,
    };
    let cache_key = reusable_cache_key(&identity);
    Some(ReusableAudioCacheTarget {
        identity,
        audio_path: cache_dir
            .join(REUSABLE_CACHE_TRACKS_DIR)
            .join(format!("{cache_key}.{CACHE_FILE_EXTENSION}")),
        metadata_path: cache_dir
            .join(REUSABLE_CACHE_METADATA_DIR)
            .join(format!("{cache_key}.json")),
        cache_key,
    })
}

fn reusable_cache_key(identity: &OnlineAudioCacheIdentity) -> String {
    let input = format!(
        "{}\0{}\0{}",
        identity.provider_id, identity.track_id, identity.quality
    );
    format!("{:016x}", stable_hash64(input.as_bytes()))
}

fn stable_hash64(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf29ce484222325_u64;
    for byte in bytes {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn read_reusable_cache_metadata(
    target: &ReusableAudioCacheTarget,
) -> Option<ReusableAudioCacheMetadata> {
    let content = fs::read_to_string(&target.metadata_path).ok()?;
    serde_json::from_str(&content).ok()
}

fn metadata_matches_target(
    metadata: &ReusableAudioCacheMetadata,
    target: &ReusableAudioCacheTarget,
) -> bool {
    metadata.version == REUSABLE_CACHE_METADATA_VERSION
        && metadata.cache_key == target.cache_key
        && metadata.provider_id == target.identity.provider_id
        && metadata.track_id == target.identity.track_id
        && metadata.quality == target.identity.quality
}

pub(crate) fn commit_write(
    target: &ReusableAudioCacheTarget,
    url: &str,
    content_length: Option<u64>,
    path: &Path,
) {
    let Some(audio_file) = path.file_name().and_then(|name| name.to_str()) else { return; };
    let timestamp = unix_timestamp_secs();
    let metadata = ReusableAudioCacheMetadata {
        version: REUSABLE_CACHE_METADATA_VERSION,
        cache_key: target.cache_key.clone(),
        provider_id: target.identity.provider_id.clone(),
        track_id: target.identity.track_id.clone(),
        quality: target.identity.quality.clone(),
        actual_quality: target.identity.actual_quality.clone(),
        url: url.to_string(),
        content_length,
        completed: true,
        audio_file: Some(audio_file.into()),
        created_at: timestamp,
        last_accessed_at: timestamp,
    };
    let previous = read_reusable_cache_metadata(target).and_then(|meta| audio_path(target, &meta));
    if write_metadata_file(target, &metadata).is_ok() {
        super::files::record_change();
        if let Some(previous) = previous.filter(|previous| previous != path) {
            super::files::remove_if_unused(&previous);
        }
    }
}

fn write_metadata_file(target: &ReusableAudioCacheTarget, metadata: &ReusableAudioCacheMetadata) -> std::io::Result<()> {
    let directory = target.metadata_path.parent().ok_or(std::io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(directory)?;
    fs::write(&target.metadata_path, serde_json::to_vec(metadata)?)
}

fn unix_timestamp_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}


/// Keep legacy cache paths readable. New writes publish an immutable file by updating its metadata.
fn audio_path(target: &ReusableAudioCacheTarget, metadata: &ReusableAudioCacheMetadata) -> Option<PathBuf> {
    match metadata.audio_file.as_deref() {
        None => Some(target.audio_path.clone()),
        Some(name) if name.starts_with(CACHE_FILE_PREFIX)
            && name.ends_with(".audio")
            && !name.contains(['/', '\\', ':']) => {
                Some(target.audio_path.parent()?.parent()?.join(name))
            }
        _ => None,
    }
}

pub(crate) fn get(target: &ReusableAudioCacheTarget) -> Result<Option<(PathBuf, LocalFile, LocalFile, u64)>, String> {
    let Some(metadata) = read_reusable_cache_metadata(target) else { return Ok(None); };
    if !metadata_matches_target(&metadata, target) || !metadata.completed { return Ok(None); }
    let Some(path) = audio_path(target, &metadata) else { return Ok(None); };
    let Ok(lease) = super::files::read_lease(&path) else { return Ok(None); };
    let Ok(file) = LocalFile::read(&path) else { return Ok(None); };
    let Ok(info) = fs::metadata(&path) else { return Ok(None); };
    if info.len() == 0 || metadata.content_length.is_some_and(|length| info.len() < length) {
        return Ok(None);
    }
    let length = metadata.content_length.unwrap_or(info.len());
    // Do not replace a newer publication when touching an older entry.
    Ok(Some((path, file, lease, length)))
}

pub(crate) fn begin_write(directory: &PathBuf, url: &str) -> Result<(PathBuf, LocalFile, LocalFile, LocalFile), String> {
    fs::create_dir_all(directory).map_err(|error| error.to_string())?;
    let path = create_cache_file_path(directory, url);
    let lease = super::files::read_lease(&path).map_err(|error| error.to_string())?;
    let writer = LocalFile::open(&path, true, true).map_err(|error| error.to_string())?;
    let reader = LocalFile::read(&path).map_err(|error| error.to_string())?;
    Ok((path, writer, reader, lease))
}

pub(crate) fn invalidate(directory: &PathBuf, identity: OnlineAudioCacheIdentity) {
    let Some(target) = target(directory, identity) else { return; };
    let existing = read_reusable_cache_metadata(&target).and_then(|meta| audio_path(&target, &meta));
    if fs::remove_file(&target.metadata_path).is_ok() { super::files::record_change(); }
    if let Some(path) = existing { super::files::remove_if_unused(&path); }
}

pub(crate) fn abort_write(path: PathBuf) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(200));
        super::files::remove_if_unused(&path);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn audio_publication_preserves_legacy_content_until_commit_and_protects_open_reads() {
        let root = std::env::temp_dir().join(format!("mono-cache-test-{}", uuid::Uuid::new_v4()));
        let identity = OnlineAudioCacheIdentity {
            provider_id: "provider".into(), track_id: "song".into(),
            quality: "lossless".into(), actual_quality: None,
        };
        let target = target(&root, identity.clone()).unwrap();
        fs::create_dir_all(target.audio_path.parent().unwrap()).unwrap();
        fs::write(&target.audio_path, b"old").unwrap();
        let metadata = ReusableAudioCacheMetadata {
            version: REUSABLE_CACHE_METADATA_VERSION, cache_key: target.cache_key.clone(),
            provider_id: identity.provider_id, track_id: identity.track_id, quality: identity.quality,
            actual_quality: None, url: "https://example.test/song".into(),
            content_length: Some(3), completed: true, audio_file: None,
            created_at: 0, last_accessed_at: 0,
        };
        write_metadata_file(&target, &metadata).unwrap();

        let (old_path, mut old, old_lease, _) = get(&target).unwrap().unwrap();
        let (path, mut writer, reader, lease) = begin_write(&root, &metadata.url).unwrap();
        writer.write_all(b"new!").unwrap();
        writer.sync_all().unwrap();
        assert_eq!(get(&target).unwrap().unwrap().0, old_path);
        assert!(!super::super::files::remove_if_unused(&path));

        commit_write(&target, &metadata.url, Some(4), &path);
        let (new_path, mut new, new_lease, _) = get(&target).unwrap().unwrap();
        assert_eq!(new_path, path);
        let mut bytes = Vec::new();
        old.read_to_end(&mut bytes).unwrap();
        assert_eq!(bytes, b"old");
        bytes.clear();
        new.read_to_end(&mut bytes).unwrap();
        assert_eq!(bytes, b"new!");
        drop((old, old_lease, new, new_lease, writer, reader, lease));
        fs::remove_dir_all(root).unwrap();
    }
}
