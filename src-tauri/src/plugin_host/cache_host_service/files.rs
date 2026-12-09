use crate::plugin_host::storage_files::local as fs;
use chrono::{Days, Local};
use serde::Serialize;
use std::{

    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

static REVISION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub(crate) fn revision() -> u64 {
    REVISION.load(std::sync::atomic::Ordering::Relaxed)
}

pub(super) fn record_change() {
    REVISION.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
}

pub(crate) fn get_cover(path: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let _lease = read_lease(path)?;
    let file = crate::plugin_host::storage_files::LocalFile::read(path)?;
    let mut bytes = Vec::new();
    const LIMIT: u64 = 64 * 1024 * 1024;
    file.take(LIMIT + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > LIMIT { return Err(std::io::ErrorKind::InvalidData.into()); }
    Ok(bytes)
}

pub(crate) fn store_cover(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let _lease = read_lease(path)?;
    fs::write(path, bytes)?;
    record_change();
    Ok(())
}

const MONO_CACHE_DIR: &str = "mono-cache";
const ONLINE_AUDIO_CACHE_DIR: &str = "online-audio-cache";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CacheCleanupSnapshot {
    pub(crate) removed_files: usize,
    pub(crate) removed_bytes: u64,
    pub(crate) remaining_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CacheStatusSnapshot {
    pub(crate) files: usize,
    pub(crate) bytes: u64,
    pub(crate) path: String,
    pub(crate) directories: Vec<CacheDirectorySnapshot>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CacheDirectorySnapshot {
    pub(crate) name: String,
    pub(crate) path: String,
    pub(crate) bytes: u64,
    pub(crate) files: usize,
}

pub(crate) fn system_temp_cache_dir() -> PathBuf {
    std::env::temp_dir().join("mono-player")
}

pub(crate) fn mono_cache_dir(cache_dir: &Path) -> PathBuf {
    cache_dir.join(MONO_CACHE_DIR)
}

pub(crate) fn online_audio_cache_dir(cache_dir: &Path) -> PathBuf {
    mono_cache_dir(cache_dir).join(ONLINE_AUDIO_CACHE_DIR)
}

pub(crate) fn start_daily_cache_cleanup(cache_dir: Arc<Mutex<PathBuf>>) {
    thread::spawn(move || loop {
        thread::sleep(duration_until_next_midnight());
        let Ok(cache_dir) = cache_dir.lock().map(|path| path.clone()) else {
            continue;
        };
        cleanup_online_audio_cache_files(&cache_dir, None);
    });
}

pub(crate) fn cleanup_online_audio_cache_files(
    cache_dir: &PathBuf,
    active_cache_path: Option<&PathBuf>,
) {
    let online_audio_cache_dir = online_audio_cache_dir(cache_dir);
    for entry in cache_entries(
        &online_audio_cache_dir,
        &active_cache_path.into_iter().cloned().collect::<Vec<_>>(),
    ) {
        remove_if_unused(&entry.path);
    }
}



pub(crate) fn clear_cache_files_checked<E>(
    cache_dir: &PathBuf,
    active_cache_paths: &[PathBuf],
    mut authorize: impl FnMut() -> Result<(),E>,
) -> Result<CacheCleanupSnapshot,E> {
    let mut removed_files = 0;
    let mut removed_bytes = 0;

    for entry in cache_entries(&mono_cache_dir(cache_dir), active_cache_paths) {
        if is_custom_cover(&entry.path) {
            continue;
        }
        authorize()?;
        if remove_if_unused(&entry.path) {
            removed_files += 1;
            removed_bytes += entry.size;
        }
    }

    Ok(CacheCleanupSnapshot {
        removed_files,
        removed_bytes,
        remaining_bytes: cache_entries(&mono_cache_dir(cache_dir), active_cache_paths)
            .into_iter()
            .map(|entry| entry.size)
            .sum(),
    })
}

pub(crate) fn prune_cache_files(
    cache_dir: &PathBuf,
    active_cache_paths: &[PathBuf],
    max_bytes: u64,
) -> CacheCleanupSnapshot {
    let mut entries = cache_entries(&mono_cache_dir(cache_dir), active_cache_paths);
    // Separation results are expensive to regenerate and survive automatic eviction.
    // Explicit cache clearing still removes them.
    let karaoke_root = fs::canonicalize(mono_cache_dir(cache_dir).join("karaoke")).ok();
    let mut preserved_bytes = 0;
    entries.retain(|entry| {
        if karaoke_root.as_ref().is_some_and(|root| entry.path.starts_with(root)) {
            preserved_bytes += entry.size;
            false
        } else {
            true
        }
    });
    let mut total_bytes = entries.iter().map(|entry| entry.size).sum::<u64>();
    let mut removed_files = 0;
    let mut removed_bytes = 0;

    entries.sort_by_key(|entry| entry.modified);
    for entry in entries {
        if total_bytes <= max_bytes {
            break;
        }
        if is_custom_cover(&entry.path) {
            continue;
        }
        if remove_if_unused(&entry.path) {
            removed_files += 1;
            removed_bytes += entry.size;
            total_bytes = total_bytes.saturating_sub(entry.size);
        }
    }

    CacheCleanupSnapshot {
        removed_files,
        removed_bytes,
        remaining_bytes: total_bytes + preserved_bytes,
    }
}

pub(crate) fn cache_status(
    cache_dir: &PathBuf,
    active_cache_paths: &[PathBuf],
) -> CacheStatusSnapshot {
    let root = mono_cache_dir(cache_dir);
    let entries = cache_entries(&root, active_cache_paths);
    let mut groups = std::collections::BTreeMap::<String, (usize, u64)>::new();
    for name in [
        "online-audio-cache",
        "plugin-lyrics",
        "plugin-covers",
        "cover-thumbnails",
    ] {
        groups.insert(name.to_string(), (0, 0));
    }
    if let Ok(children) = fs::read_dir(&root) {
        for child in children.flatten() {
            if child.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
                groups
                    .entry(child.file_name().to_string_lossy().into_owned())
                    .or_default();
            }
        }
    }
    if let Ok(canonical_root) = fs::canonicalize(&root) {
        for entry in &entries {
            if let Ok(relative) = entry.path.strip_prefix(&canonical_root) {
                let name = if relative.components().count() > 1 {
                    relative
                        .components()
                        .next()
                        .unwrap()
                        .as_os_str()
                        .to_string_lossy()
                        .into_owned()
                } else {
                    ".".to_string()
                };
                let group = groups.entry(name).or_default();
                group.0 += 1;
                group.1 += entry.size;
            }
        }
    }
    CacheStatusSnapshot {
        files: entries.len(),
        bytes: entries.iter().map(|entry| entry.size).sum(),
        path: root.to_string_lossy().into_owned(),
        directories: groups
            .into_iter()
            .map(|(name, (files, bytes))| CacheDirectorySnapshot {
                path: if name == "." {
                    root.clone()
                } else {
                    root.join(&name)
                }
                .to_string_lossy()
                .into_owned(),
                name,
                files,
                bytes,
            })
            .collect(),
    }
}



fn is_custom_cover(path: &Path) -> bool {
    let directory = path
        .parent()
        .and_then(Path::file_name)
        .and_then(|name| name.to_str());
    matches!(directory, Some("cover-originals" | "cover-thumbnails"))
        && path
            .file_name()
            .and_then(|name| name.to_str())
            .map(|name| name.starts_with("custom-"))
            .unwrap_or(false)
}

fn lease_file(path: &Path) -> std::io::Result<crate::plugin_host::storage_files::LocalFile> {
    use std::hash::{Hash, Hasher};
    let name = path.file_name().ok_or(std::io::ErrorKind::InvalidInput)?;
    let parent = path.parent().ok_or(std::io::ErrorKind::InvalidInput)?;
    let root = parent.join(".cache-locks");
    if parent.file_name().is_some_and(|name| name == "cover-originals") {
        // Legacy artwork can be read or cleared only while its directory exists.
        match fs::create_dir(&root) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists && fs::is_dir(&root) => {}
            Err(error) => return Err(error),
        }
    } else {
        fs::create_dir_all(&root)?;
    }
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    name.to_string_lossy().to_lowercase().hash(&mut hasher);
    crate::plugin_host::storage_files::LocalFile::open(root.join(format!("{:02x}.lock", hasher.finish() % 64)), true, false)
}

pub(crate) fn read_lease(path: &Path) -> std::io::Result<crate::plugin_host::storage_files::LocalFile> {
    let lease = lease_file(path)?;
    lease.try_lock_shared()?;
    Ok(lease)
}

pub(crate) fn remove_if_unused(path: &Path) -> bool {
    let Ok(lease) = lease_file(path) else { return false; };
    lease.try_lock().is_ok() && fs::remove_file(path).is_ok()
}

struct CacheEntry {
    path: PathBuf,
    size: u64,
    modified: SystemTime,
}

fn cache_entries(cache_dir: &PathBuf, active_cache_paths: &[PathBuf]) -> Vec<CacheEntry> {
    cache_files_in_dir(cache_dir, active_cache_paths)
}

fn cache_files_in_dir(cache_dir: &PathBuf, active_cache_paths: &[PathBuf]) -> Vec<CacheEntry> {
    let Ok(cache_root) = fs::canonicalize(cache_dir) else {
        return Vec::new();
    };
    cache_files_in_dir_inner(&cache_root, &cache_root, active_cache_paths)
}

fn cache_files_in_dir_inner(
    cache_root: &PathBuf,
    cache_dir: &PathBuf,
    active_cache_paths: &[PathBuf],
) -> Vec<CacheEntry> {
    let Ok(entries) = fs::read_dir(cache_dir) else {
        return Vec::new();
    };

    let mut cache_entries = Vec::new();
    for entry in entries.flatten() {
        if entry.file_name() == ".cache-locks" { continue; }
        let path = entry.path();
        let Ok(canonical_path) = fs::canonicalize(&path) else {
            continue;
        };
        if !canonical_path.starts_with(cache_root) {
            continue;
        }
        if active_cache_paths
            .iter()
            .any(|active| active == &canonical_path || active == &path)
        {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if metadata.is_dir() {
            cache_entries.extend(cache_files_in_dir_inner(
                cache_root,
                &canonical_path,
                active_cache_paths,
            ));
            continue;
        }
        if !metadata.is_file() {
            continue;
        }
        cache_entries.push(CacheEntry {
            path: canonical_path,
            size: metadata.len(),
            modified: metadata.modified().unwrap_or(UNIX_EPOCH),
        });
    }
    cache_entries
}

fn duration_until_next_midnight() -> Duration {
    let now = Local::now();
    let tomorrow = now
        .date_naive()
        .checked_add_days(Days::new(1))
        .and_then(|date| date.and_hms_opt(0, 0, 0))
        .and_then(|midnight| midnight.and_local_timezone(Local).single());

    let Some(next_midnight) = tomorrow else {
        return Duration::from_secs(24 * 60 * 60);
    };

    let seconds = (next_midnight - now).num_seconds().max(60) as u64;
    Duration::from_secs(seconds)
}
