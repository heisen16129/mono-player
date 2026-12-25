use super::storage_files::{local as fs,LocalFile as File};
use super::{manifest::{self, Trust}, package::{self, VerifiedPackage}};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use sha2::{Digest, Sha256};
use std::{io::{Read, Write}, path::Path};

fn io_error(_: std::io::Error) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, "Installed package archive is unavailable")
}

pub(crate) fn persist(plugin_root: &Path, revision: &str, bytes: &[u8]) -> Result<()> {
    let path = plugin_root.join(format!("{revision}.mono-plugin"));
    if fs::try_exists(&path).map_err(io_error)? {
        let metadata = fs::symlink_metadata(&path).map_err(io_error)?;
        if !metadata.is_file() || metadata.file_type().is_symlink() {
            return Err(HostError::invalid("Archive is not a regular file"));
        }
        let mut existing = Vec::new();
        File::read(path).map_err(io_error)?.take(bytes.len() as u64 + 1)
            .read_to_end(&mut existing).map_err(io_error)?;
        if existing != bytes { return Err(HostError::invalid("Existing archive failed integrity verification")); }
        return Ok(());
    }
    let staging = plugin_root.join(format!(".archive-{}", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut file = File::open(&staging,true,true).map_err(io_error)?;
        file.write_all(bytes).map_err(io_error)?;
        file.sync_all().map_err(io_error)?;
        drop(file);
        fs::rename(&staging, path).map_err(io_error)
    })();
    if fs::try_exists(&staging).unwrap_or(false) { let _ = fs::remove_file(staging); }
    result
}

pub(crate) fn load(root: &Path, plugin_id: &str, revision: &str) -> Result<VerifiedPackage> {
    load_with_trust(root,plugin_id,revision,Trust::Untrusted)
}

pub(crate) fn load_with_trust(root:&Path,plugin_id:&str,revision:&str,trust:Trust)->Result<VerifiedPackage>{
    if !manifest::valid_name(plugin_id) || !manifest::valid_path(plugin_id)
        || revision.len() != 64 || !revision.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(HostError::invalid("Invalid archive identity"));
    }
    let plugin_root = root.join(plugin_id);
    for directory in [root, plugin_root.as_path()] {
        let metadata = fs::symlink_metadata(directory).map_err(io_error)?;
        if !metadata.is_dir() || metadata.file_type().is_symlink() {
            return Err(HostError::invalid("Archive directory is not a regular directory"));
        }
    }
    let path = plugin_root.join(format!("{revision}.mono-plugin"));
    let metadata = fs::symlink_metadata(&path).map_err(io_error)?;
    if !metadata.is_file() || metadata.file_type().is_symlink() {
        return Err(HostError::invalid("Archive is not a regular file"));
    }
    let mut bytes = Vec::new();
    File::read(path).map_err(io_error)?.take(package::MAX_ARCHIVE + 1)
        .read_to_end(&mut bytes).map_err(io_error)?;
    if bytes.len() as u64 > package::MAX_ARCHIVE || format!("{:x}",Sha256::digest(&bytes)) != revision {
        return Err(HostError::invalid("Archive revision check failed"));
    }
    let package = inspect_package(&bytes, trust)?;
    if package.manifest.id != plugin_id { return Err(HostError::invalid("Archive identity changed")); }
    Ok(package)
}

pub(crate) fn inspect_package(bytes: &[u8], trust: Trust) -> Result<VerifiedPackage> {
    let package = package::inspect(bytes, trust, env!("CARGO_PKG_VERSION"))?;
    super::host_js::validate_contracts(&package.manifest, &package.files)?;
    Ok(package)
}
