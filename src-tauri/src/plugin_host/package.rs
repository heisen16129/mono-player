use super::manifest::{self, Trust};
use crate::models::plugin_host::{HostError, Manifest, Result};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    io::{Cursor, Read},
};

pub(crate) const MAX_FILE: u64 = 16 * 1024 * 1024;
pub(crate) const MAX_TOTAL: u64 = 64 * 1024 * 1024;
pub(crate) const MAX_ENTRIES: usize = 2048;
pub(crate) const MAX_ARCHIVE: u64 = 128 * 1024 * 1024;

pub(crate) struct VerifiedPackage {
    pub manifest: Manifest,
    pub revision: String,
    pub files: BTreeMap<String, Vec<u8>>,
}

pub(crate) fn theme_video_mime(path: &str, bytes: &[u8]) -> Result<&'static str> {
    if bytes.len() > 8 * 1024 * 1024 {
        return Err(HostError::invalid("Theme video exceeds 8 MiB"));
    }
    match path.rsplit('.').next() {
        Some("mp4") if bytes.get(4..8)==Some(b"ftyp") => Ok("video/mp4"),
        Some("webm") if bytes.starts_with(b"\x1a\x45\xdf\xa3") => Ok("video/webm"),
        _ => Err(HostError::invalid("Unsupported theme video format")),
    }
}

pub(crate) fn theme_artwork_mime(bytes: &[u8]) -> Result<&'static str> {
    if bytes.len() > 4 * 1024 * 1024 {
        return Err(HostError::invalid("Theme image exceeds 4 MiB"));
    }
    match image::guess_format(bytes) {
        Ok(image::ImageFormat::WebP) => Ok("image/webp"),
        Ok(image::ImageFormat::Png) => Ok("image/png"),
        Ok(image::ImageFormat::Jpeg) => Ok("image/jpeg"),
        _ => Err(HostError::invalid("Unsupported theme image format")),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Integrity {
    algorithm: String,
    files: BTreeMap<String, String>,
}

pub(crate) fn inspect(bytes: &[u8], trust: Trust, host_version: &str) -> Result<VerifiedPackage> {
    inspect_for_build(bytes, trust, Some(host_version))
}

pub(crate) fn inspect_for_build(bytes: &[u8], trust: Trust, host_version: Option<&str>) -> Result<VerifiedPackage> {
    if bytes.len() as u64 > MAX_ARCHIVE {
        return Err(HostError::invalid("Package exceeds size limit"));
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| HostError::invalid("Invalid plugin archive"))?;
    if zip.len() > MAX_ENTRIES {
        return Err(HostError::invalid("Package contains too many entries"));
    }
    let mut files = BTreeMap::new();
    let mut names = HashSet::new();
    let mut total = 0;
    for index in 0..zip.len() {
        let mut file = zip
            .by_index(index)
            .map_err(|_| HostError::invalid("Invalid archive entry"))?;
        let name = file.name().to_string();
        let path = if file.is_dir() {
            name.trim_end_matches('/')
        } else {
            &name
        };
        if !manifest::valid_path(path) || !names.insert(path.to_lowercase()) {
            return Err(HostError::invalid("Unsafe or duplicate package path"));
        }
        if file.unix_mode().is_some_and(|mode| {
            let kind = mode & 0o170000;
            kind != 0 && kind != 0o100000 && kind != 0o040000
        }) {
            return Err(HostError::invalid(
                "Special files and symlinks are forbidden",
            ));
        }
        if file.is_dir() {
            continue;
        }
        if file.size() > MAX_FILE || total + file.size() > MAX_TOTAL {
            return Err(HostError::invalid("Expanded package exceeds size limit"));
        }
        let mut contents = Vec::new();
        (&mut file)
            .take(MAX_FILE + 1)
            .read_to_end(&mut contents)
            .map_err(|_| HostError::invalid("Cannot decode package file"))?;
        if contents.len() as u64 != file.size() || contents.len() as u64 > MAX_FILE {
            return Err(HostError::invalid("Invalid expanded file size"));
        }
        total += contents.len() as u64;
        files.insert(name, contents);
    }
    let integrity: Integrity = serde_json::from_slice(
        files
            .get("integrity.json")
            .ok_or_else(|| HostError::invalid("Package integrity manifest is missing"))?,
    )
    .map_err(|_| HostError::invalid("Invalid integrity manifest"))?;
    if integrity.algorithm != "sha256" || integrity.files.len() + 1 != files.len() {
        return Err(HostError::invalid(
            "Integrity manifest does not cover package files",
        ));
    }
    for (name, expected) in integrity.files {
        if name == "integrity.json" || expected.len() != 64 {
            return Err(HostError::invalid("Invalid integrity entry"));
        }
        let contents = files
            .get(&name)
            .ok_or_else(|| HostError::invalid("Integrity file is missing"))?;
        if expected != format!("{:x}", Sha256::digest(contents)) {
            return Err(HostError::invalid("Package integrity check failed"));
        }
    }
    if files.contains_key("manifest.json") {
        return Err(HostError::invalid("Legacy manifest.json is no longer supported; rebuild the plugin with package.json"));
    }
    let manifest = manifest::parse_package_metadata(
        files.get("package.json").ok_or_else(|| HostError::invalid("Plugin package requires package.json"))?,
        trust,
        host_version,
    )?;
    for module in &manifest.modules {
        if let Some(path) = &module.remote_contract {
            let raw = files.get(path).ok_or_else(|| HostError::invalid("Host JS Remote contract is missing"))?;
            let _: Vec<serde_json::Value> = serde_json::from_slice(raw)
                .map_err(|_| HostError::invalid("Host JS Remote contract must be a JSON array"))?;
        }
        if !files.contains_key(&module.entry) {
            return Err(HostError::invalid("Declared module entry is missing"));
        }
    }
    for art in manifest.themes.iter().filter_map(|theme| theme.artwork.as_ref()) {
        for path in [&art.background, &art.preview] {
            let bytes = files.get(path).ok_or_else(|| HostError::invalid("Declared theme image is missing"))?;
            theme_artwork_mime(bytes)?;
        }
        if let Some(path) = &art.video {
            let bytes = files.get(path).ok_or_else(|| HostError::invalid("Declared theme video is missing"))?;
            theme_video_mime(path, bytes)?;
        }
    }
    let package = VerifiedPackage {
        manifest,
        revision: format!("{:x}", Sha256::digest(bytes)),
        files,
    };
    if package.manifest.modules.iter().any(|module| module.runtime == crate::models::plugin_host::Runtime::Client) {
        super::ui_build::Build::inspect(&package)?;
    }
    Ok(package)
}


