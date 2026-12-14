use crate::{
    models::plugin_host::{ErrorCode, HostError, Result},
    plugin_host::remote::native::CallContext,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashSet,
    io::Read,
    sync::Mutex,
    time::{Duration, Instant},
};

pub(super) mod download;

pub(super) const PLUGIN_ID: &str = "mono.plugin-market-preview";
const REPOSITORY: &str = "heisen16129/mono-plugin-store";
const CATALOG_URL: &str = "https://raw.githubusercontent.com/heisen16129/mono-plugin-store/master/catalog.json";
const CATALOG_CONTENTS_URL: &str =
    "https://api.github.com/repos/heisen16129/mono-plugin-store/contents/catalog.json?ref=master";
const MAX_BYTES: usize = 1024 * 1024;
const TTL: Duration = Duration::from_secs(300);
static CACHE: Mutex<Option<(Instant, Value)>> = Mutex::new(None);

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Catalog {
    schema_version: u32,
    plugins: Vec<Entry>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    id: String,
    name: String,
    version: String,
    min_host_version: String,
    permissions: Vec<String>,
    category: String,
    channel: String,
    download_url: String,
    sha256: String,
    size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    icon_webp: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    experimental: bool,
}

fn error(message: &str) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, message)
}

fn bounded(text: &str, max_bytes: usize) -> bool {
    !text.trim().is_empty() && text.len() <= max_bytes
}

fn decode(bytes: &[u8]) -> Result<Value> {
    let bad = || error("Invalid Mono marketplace catalog");
    if bytes.len() > MAX_BYTES {
        return Err(bad());
    }
    let mut catalog: Catalog = serde_json::from_slice(bytes).map_err(|_| bad())?;
    if catalog.schema_version != 1 || catalog.plugins.len() > 256 {
        return Err(bad());
    }
    let mut seen = HashSet::new();
    for entry in &mut catalog.plugins {
        let version = semver::Version::parse(&entry.version).map_err(|_| bad())?;
        let name = format!("{}-{}", entry.id, entry.version);
        let release = format!("https://github.com/{REPOSITORY}/releases/download/{}-v{}/{name}.mono-plugin", entry.id, entry.version);
        if !bounded(&entry.id, 128)
            || !entry.id.as_bytes()[0].is_ascii_alphanumeric()
            || entry.id.starts_with("mono.")
            || !entry.id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'-'))
            || !bounded(&entry.name, 320)
            || !bounded(&entry.version, 96)
            || !version.build.is_empty()
            || !bounded(&entry.min_host_version, 96)
            || semver::Version::parse(&entry.min_host_version).is_err()
            || !matches!(entry.category.as_str(), "music-sources" | "lyrics-backgrounds" | "appearance-tools")
            || !matches!(entry.channel.as_str(), "stable" | "experimental")
            || !seen.insert((entry.id.clone(), entry.channel.clone()))
            || entry.download_url != release
            || entry.size == 0
            || entry.sha256.len() != 64
            || !entry.sha256.bytes().all(|b| b.is_ascii_hexdigit())
            || entry.permissions.len() > 128
            || entry.permissions.iter().any(|value| !bounded(value, 128))
            || entry.author.as_ref().is_some_and(|value| value.len() > 1024)
            || entry.description.as_ref().is_some_and(|value| value.len() > 4096)
        {
            return Err(bad());
        }
        // The manifest stores the WebP as base64, never as a remote image URL.
        entry.icon_webp = entry.icon_webp.take().filter(|icon| {
            icon.len() <= 131_072 && icon.starts_with("UklGR")
                && icon.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
        });
    }
    serde_json::to_value(catalog).map_err(|_| bad())
}

pub(super) fn list(refresh: bool, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    if !refresh {
        if let Some((_, value)) = CACHE.lock().ok().and_then(|cache| cache.as_ref()
            .filter(|(loaded, _)| loaded.elapsed() < TTL).cloned()) {
            return Ok(value);
        }
    }
    let value = fetch(context.deadline.remaining().min(Duration::from_secs(25)))?;
    context.check()?;
    if let Ok(mut cache) = CACHE.lock() {
        *cache = Some((Instant::now(), value.clone()));
    }
    Ok(value)
}

fn fetch(timeout: Duration) -> Result<Value> {
    let start = Instant::now();
    match fetch_once(timeout.min(Duration::from_secs(10)), false) {
        Ok(value) => Ok(value),
        Err((first, retryable)) => {
            let remaining = timeout.saturating_sub(start.elapsed());
            if retryable && remaining >= Duration::from_secs(2) {
                fetch_once(remaining, true).map_err(|(error, _)| error)
            } else {
                Err(first)
            }
        }
    }
}

fn fetch_once(timeout: Duration, alternate: bool) -> std::result::Result<Value, (HostError, bool)> {
    // The fallback is GitHub's own Contents endpoint for the identical file.
    let (url, host, media_type) = if alternate {
        (CATALOG_CONTENTS_URL, "api.github.com", "application/vnd.github.raw+json")
    } else {
        (CATALOG_URL, "raw.githubusercontent.com", "application/json")
    };
    #[cfg(not(windows))]
    let _ = host;
    let builder = reqwest::blocking::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(timeout.min(Duration::from_secs(10)))
        .timeout(timeout);
    #[cfg(windows)]
    let builder = match system_proxy::configured(host) {
        Some(proxy) => builder.proxy(proxy),
        None => builder,
    };
    let client = builder.build().map_err(|_| (error("Cannot initialize GitHub catalog HTTP client"), false))?;
    let response = client.get(url)
        .header(reqwest::header::ACCEPT, media_type)
        .header(reqwest::header::USER_AGENT, "Mono-Player-Market")
        .send().map_err(|failure| {
            let kind = if failure.is_timeout() { "timeout" }
                else if failure.is_connect() { "connection failed" }
                else { "request failed" };
            (error(&format!("GitHub catalog {kind}")), failure.is_timeout() || failure.is_connect() || failure.is_request())
        })?;
    if !response.status().is_success() {
        return Err((error(&format!("GitHub catalog returned HTTP {}", response.status().as_u16())), response.status().is_server_error()));
    }
    if response.content_length().is_some_and(|n| n > MAX_BYTES as u64) {
        return Err((error("GitHub catalog response exceeds size limit"), false));
    }
    let mut bytes = Vec::new();
    response.take(MAX_BYTES as u64 + 1).read_to_end(&mut bytes).map_err(|_| (error("Could not read GitHub catalog response body"), true))?;
    decode(&bytes).map_err(|error| (error, false))
}

// Keep Windows proxy support scoped to the market instead of changing other
// HTTP clients. Never change Windows settings or hard-code a local proxy.
#[cfg(windows)]
mod system_proxy {
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RRF_RT_REG_SZ,
    };
    const SETTINGS: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(Some(0)).collect()
    }
    fn string(name: &str) -> Option<String> {
        let mut buffer = [0u16; 2048];
        let mut bytes = (buffer.len() * 2) as u32;
        let status = unsafe {
            RegGetValueW(HKEY_CURRENT_USER, wide(SETTINGS).as_ptr(), wide(name).as_ptr(), RRF_RT_REG_SZ,
                std::ptr::null_mut(), buffer.as_mut_ptr().cast(), &mut bytes)
        };
        if status != 0 { return None; }
        let end = buffer.iter().position(|&value| value == 0)?;
        String::from_utf16(&buffer[..end]).ok()
    }
    fn enabled() -> bool {
        let mut value = 0u32;
        let mut bytes = 4;
        let status = unsafe {
            RegGetValueW(HKEY_CURRENT_USER, wide(SETTINGS).as_ptr(), wide("ProxyEnable").as_ptr(), RRF_RT_REG_DWORD,
                std::ptr::null_mut(), (&mut value as *mut u32).cast(), &mut bytes)
        };
        status == 0 && value != 0
    }
    pub(super) fn configured(host: &str) -> Option<reqwest::Proxy> {
        if ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"]
            .into_iter().any(|key| std::env::var_os(key).is_some_and(|value| !value.is_empty()))
            || !enabled()
        {
            return None;
        }
        let server = string("ProxyServer")?;
        let selected = if server.contains('=') {
            server.split(';').filter_map(|part| part.split_once('='))
                .find_map(|(protocol, address)| protocol.trim().eq_ignore_ascii_case("https").then_some(address.trim()))?
        } else {
            server.trim()
        };
        if selected.is_empty() { return None; }
        let bypass = string("ProxyOverride").unwrap_or_default();
        if bypass.split(';').map(|item| item.trim().to_ascii_lowercase())
            .any(|item| item == "*" || item == host || item.strip_prefix("*.").is_some_and(|suffix| {
                host.strip_suffix(suffix).is_some_and(|prefix| prefix.ends_with('.'))
            })) {
            return None;
        }
        reqwest::Proxy::https(selected).ok().map(|proxy| proxy.no_proxy(reqwest::NoProxy::from_env()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn entry() -> Value {
        json!({"id":"org.mono.example","name":"Example","version":"1.0.0","minHostVersion":"0.1.0",
            "permissions":["files.read"],"category":"appearance-tools","channel":"stable","size":100,
            "sha256":"0".repeat(64),"downloadUrl":format!("https://github.com/{REPOSITORY}/releases/download/org.mono.example-v1.0.0/org.mono.example-1.0.0.mono-plugin")})
    }
    fn read(entries: &[Value]) -> Result<Value> {
        decode(&serde_json::to_vec(&json!({"schemaVersion":1,"plugins":entries})).unwrap())
    }
    #[test]
    fn accepts_only_bounded_catalog_and_exact_release_assets() {
        let item = entry();
        assert!(read(&[item.clone()]).is_ok());
        assert!(read(&[item.clone(), item.clone()]).is_err());
        let mut altered = item;
        altered["downloadUrl"] = json!(format!("{}?next=1", altered["downloadUrl"].as_str().unwrap()));
        assert!(read(&[altered]).is_err());
        assert!(decode(br#"{"schemaVersion":2,"plugins":[]}"#).is_err());
        assert!(decode(&vec![b' '; MAX_BYTES + 1]).is_err());
    }
    #[test]
    #[ignore = "requires access to the public GitHub catalog"]
    fn reads_published_catalog() {
        let result = fetch(Duration::from_secs(25)).expect("fetch and validate the published catalog");
        let plugins = result["plugins"].as_array().unwrap();
        assert!(!plugins.is_empty());
        println!("Loaded {} published plugins", plugins.len());
    }
    #[test]
    fn icons_cannot_trigger_remote_requests() {
        let mut item = entry();
        item["iconWebp"] = json!("https://example.test/track");
        item["readmeUrl"] = json!("https://example.test/readme");
        let result = read(&[item]).unwrap();
        assert!(result["plugins"][0].get("iconWebp").is_none());
        assert!(result["plugins"][0].get("readmeUrl").is_none());
    }
}
