use super::{error, Entry, CACHE};
use crate::{models::plugin_host::{ErrorCode, HostError, Result}, plugin_host::remote::native::CallContext};
use reqwest::{blocking::Client, redirect::Policy, Url};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fs::{self, OpenOptions}, io::{ErrorKind, Read, Write}, path::Path, sync::Mutex, time::Duration};

const MAX_PACKAGE_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::plugin_host::plugin_manager_service) struct Progress {
    received: u64,
    total: u64,
    verifying: bool,
}

const MAX_CONCURRENT: usize = 3;
type DownloadKey = (String, String);
static ACTIVE: Mutex<BTreeMap<DownloadKey, Progress>> = Mutex::new(BTreeMap::new());

struct ProgressLease(DownloadKey);
impl ProgressLease {
    fn start(owner: &str, id: &str, total: u64) -> Result<Self> {
        let key = (owner.to_owned(), id.to_owned());
        let mut active = ACTIVE.lock().map_err(|_| error("Download progress unavailable"))?;
        if active.contains_key(&key) {
            return Err(HostError::new(ErrorCode::Conflict, "This plugin already has an active download"));
        }
        if active.keys().filter(|(instance, _)| instance == owner).count() >= MAX_CONCURRENT {
            return Err(HostError::new(ErrorCode::Conflict, "Too many marketplace downloads are in progress"));
        }
        active.insert(key.clone(), Progress { received: 0, total, verifying: false });
        Ok(Self(key))
    }
    fn update(&self, received: u64, verifying: bool) {
        if let Ok(mut active) = ACTIVE.lock() {
            if let Some(progress) = active.get_mut(&self.0) {
                progress.received = received;
                progress.verifying = verifying;
            }
        }
    }
}
impl Drop for ProgressLease {
    fn drop(&mut self) { if let Ok(mut active) = ACTIVE.lock() { active.remove(&self.0); } }
}

pub(in crate::plugin_host::plugin_manager_service) fn progress(owner: &str, id: &str) -> Option<Progress> {
    ACTIVE.lock().ok()?.get(&(owner.to_owned(), id.to_owned())).copied()
}


pub(in crate::plugin_host::plugin_manager_service) fn save(
    folder: &Path, id: &str, version: &str, channel: &str, context: &CallContext<'_>,
) -> Result<String> {
    let entry = cached_entry(id, version, channel)?;
    let progress = ProgressLease::start(&context.access.consumer_binding.instance_id, id, entry.size)?;
    let payload = fetch(&entry, context.deadline.remaining().min(Duration::from_secs(26)),
        || context.check(), |received, verifying| progress.update(received, verifying))?;
    context.check()?;
    save_verified(folder, &entry, &payload)
}

fn cached_entry(id: &str, version: &str, channel: &str) -> Result<Entry> {
    let entry = {
        let cache = CACHE.lock().map_err(|_| error("Marketplace catalog unavailable"))?;
        cache.as_ref()
            .and_then(|(_, catalog)| catalog["plugins"].as_array())
            .and_then(|items| items.iter().find(|item| item["id"] == id && item["version"] == version && item["channel"] == channel))
            .cloned()
            .ok_or_else(|| HostError::invalid("Plugin version is no longer in the marketplace catalog"))?
    };
    serde_json::from_value(entry).map_err(|_| error("Invalid marketplace package metadata"))
}

const COPIES: u32 = 20;

fn package_name(entry: &Entry, index: u32) -> String {
    let stem = format!("{}-{}", entry.id, entry.version);
    if index == 0 { format!("{stem}.mono-plugin") } else { format!("{stem} ({index}).mono-plugin") }
}

// Only exact, catalog-derived names in Downloads are considered. The bytes
// returned here are the very same ones passed to the installer.
fn downloaded_bytes(folder: &Path, entry: &Entry) -> Option<Vec<u8>> {
    if entry.size == 0 || entry.size > MAX_PACKAGE_BYTES { return None; }
    let scope = crate::plugin_host::storage_files::TaskFiles::read_scope(folder.to_path_buf()).ok()?;
    (0..COPIES).find_map(|index| {
        let path = folder.join(package_name(entry, index));
        let meta = fs::symlink_metadata(&path).ok()?;
        if !meta.is_file() || meta.file_type().is_symlink() || meta.len() != entry.size { return None; }
        let mut bytes = Vec::with_capacity(entry.size as usize);
        scope.open(&path).ok()?.take(entry.size + 1).read_to_end(&mut bytes).ok()?;
        verify(entry, &bytes).ok()?;
        Some(bytes)
    })
}

pub(in crate::plugin_host::plugin_manager_service) fn checked_bytes(
    folder: &Path, id: &str, version: &str, channel: &str,
) -> Result<Vec<u8>> {
    let entry = cached_entry(id, version, channel)?;
    downloaded_bytes(folder, &entry).ok_or_else(|| HostError::invalid("No verified copy of this package remains in Downloads"))
}

pub(in crate::plugin_host::plugin_manager_service) fn add_download_status(
    catalog: &mut serde_json::Value, folder: &Path, context: &CallContext<'_>,
) -> Result<()> {
    let mut downloaded = Vec::new();
    if let Some(entries) = catalog["plugins"].as_array() {
        for raw in entries {
            context.check()?;
            let entry: Entry = serde_json::from_value(raw.clone()).map_err(|_| error("Invalid marketplace package metadata"))?;
            if downloaded_bytes(folder, &entry).is_some() {
                downloaded.push(serde_json::json!([entry.id, entry.version, entry.channel]));
            }
        }
    }
    catalog["downloaded"] = serde_json::json!(downloaded);
    Ok(())
}

fn allowed_redirect(url: &Url) -> bool {
    url.scheme() == "https" && url.port().is_none()
        && url.username().is_empty() && url.password().is_none()
        && matches!(url.host_str(), Some("release-assets.githubusercontent.com" | "objects.githubusercontent.com"))
}

fn fetch(entry: &Entry, timeout: Duration, check: impl Fn() -> Result<()>, report: impl Fn(u64, bool)) -> Result<Vec<u8>> {
    if entry.size == 0 || entry.size > MAX_PACKAGE_BYTES {
        return Err(error("Marketplace package exceeds the download size limit"));
    }
    let builder = Client::builder()
        .redirect(Policy::custom(|attempt| {
            if attempt.previous().len() <= 3 && allowed_redirect(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .connect_timeout(timeout.min(Duration::from_secs(10))).timeout(timeout);
    #[cfg(windows)]
    let builder = match super::system_proxy::configured("github.com") {
        Some(proxy) => builder.proxy(proxy),
        None => builder,
    };
    let client = builder.build().map_err(|_| error("Cannot initialize the marketplace downloader"))?;
    let mut response = client.get(&entry.download_url)
        .header(reqwest::header::USER_AGENT, "Mono-Player-Market")
        .send().map_err(|_| error("Could not connect to GitHub to download the plugin package"))?;
    if !response.status().is_success() {
        return Err(error(&format!("GitHub package download returned HTTP {}", response.status().as_u16())));
    }
    if response.content_length().is_some_and(|length| length != entry.size) {
        return Err(error("Marketplace package size does not match the catalog"));
    }
    let mut payload = Vec::with_capacity(entry.size as usize);
    let mut buffer = [0u8; 64 * 1024];
    loop {
        check()?;
        let n = response.read(&mut buffer).map_err(|_| error("Marketplace package download was interrupted"))?;
        if n == 0 { break; }
        if payload.len() + n > entry.size as usize {
            return Err(error("Marketplace package exceeds its advertised size"));
        }
        payload.extend_from_slice(&buffer[..n]);
        report(payload.len() as u64, false);
    }
    report(payload.len() as u64, true);
    verify(entry, &payload)?;
    Ok(payload)
}

fn verify(entry: &Entry, payload: &[u8]) -> Result<()> {
    if payload.len() as u64 != entry.size || !format!("{:x}", Sha256::digest(payload)).eq_ignore_ascii_case(&entry.sha256) {
        return Err(error("Marketplace package failed its size or SHA-256 check"));
    }
    Ok(())
}

fn save_verified(folder: &Path, entry: &Entry, payload: &[u8]) -> Result<String> {
    // Filenames are derived only from the validated catalog, never supplied by the frontend.
    for index in 0..COPIES {
        let name = package_name(entry, index);
        let path = folder.join(&name);
        let mut file = match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => file,
            Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
            Err(_) => return Err(error("Could not save to the system Downloads folder")),
        };
        if file.write_all(payload).and_then(|_| file.sync_all()).is_err() {
            drop(file);
            let _ = fs::remove_file(path);
            return Err(error("Could not write the marketplace package"));
        }
        return Ok(name);
    }
    Err(error("Too many copies of this plugin package in Downloads"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn progress_is_scoped_to_the_downloader_and_released_on_exit() {
        let lease = ProgressLease::start("range-unit", "first", 10).unwrap();
        let second = ProgressLease::start("range-unit", "second", 20).unwrap();
        let _third = ProgressLease::start("range-unit", "third", 30).unwrap();
        assert!(ProgressLease::start("range-unit", "first", 10).is_err());
        assert!(ProgressLease::start("range-unit", "fourth", 10).is_err());
        assert!(progress("some-other-owner", "first").is_none());
        lease.update(4, false);
        second.update(16, false);
        let status = progress("range-unit", "first").unwrap();
        assert_eq!((status.received, status.total, status.verifying), (4, 10, false));
        assert_eq!(progress("range-unit", "second").unwrap().received, 16);
        lease.update(10, true);
        assert!(progress("range-unit", "first").unwrap().verifying);
        drop(lease);
        assert!(progress("range-unit", "first").is_none());
        assert!(ProgressLease::start("range-unit", "fourth", 10).is_ok());
    }

    #[test]
    fn rejects_untrusted_redirects_and_mismatching_payloads() {
        assert!(allowed_redirect(&Url::parse("https://release-assets.githubusercontent.com/github-production-release-asset/123").unwrap()));
        for url in ["https://example.org/asset", "http://release-assets.githubusercontent.com/asset",
                    "https://release-assets.githubusercontent.com:444/asset", "https://u@release-assets.githubusercontent.com/asset"] {
            assert!(!allowed_redirect(&Url::parse(url).unwrap()));
        }
        let entry: Entry = serde_json::from_value(serde_json::json!({
            "id":"org.mono.example","name":"Test","version":"1.0.0","minHostVersion":"0.1.0","permissions":[],
            "category":"appearance-tools","channel":"stable","downloadUrl":"","size":3,
            "sha256": format!("{:x}", Sha256::digest(b"abc"))
        })).unwrap();
        assert!(verify(&entry, b"abc").is_ok());
        assert!(verify(&entry, b"abd").is_err());
        assert!(verify(&entry, b"abcd").is_err());
    }

    #[test]
    #[ignore = "requires GitHub access"]
    fn reads_real_release_asset_and_checks_sha256() {
        let catalog = super::super::fetch(Duration::from_secs(25)).unwrap();
        let entry: Entry = serde_json::from_value(catalog["plugins"].as_array().unwrap().iter()
            .min_by_key(|item| item["size"].as_u64().unwrap_or(u64::MAX)).unwrap().clone()).unwrap();
        let payload = fetch(&entry, Duration::from_secs(26), || Ok(()), |_, _| {}).unwrap();
        assert_eq!(payload.len() as u64, entry.size);
        println!("Verified {} version {} ({} bytes)", entry.id, entry.version, entry.size);
    }
}
