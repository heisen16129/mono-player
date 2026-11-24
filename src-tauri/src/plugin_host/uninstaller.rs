use super::storage_files::local as fs;
use super::{lifecycle::Instance,manifest,storage::{domain::{Domains,package_catalog},sqlite::Control},requests::Deadline};

use crate::models::sqlite_domain::PackageKey;
use crate::models::plugin_host::{ErrorCode, HostError, Result};

use serde::Serialize;
use std::path::Path;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UninstalledPackage { pub cleanup_pending: bool }

fn unavailable(_: impl std::fmt::Display) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable,"Plugin uninstall could not complete")
}

fn regular_directory(path: &Path) -> Result<bool> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(unavailable(error)),
    };
    #[cfg(windows)] {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 { return Err(HostError::invalid("Package directory is a reparse point")); }
    }
    if !metadata.is_dir() || metadata.file_type().is_symlink() {
        return Err(HostError::invalid("Package directory is not a regular directory"));
    }
    Ok(true)
}

/// Unregister a stopped external package, preserving its data schema and all
/// directories outside the host-owned package root. Grants are never retained.
pub(crate) fn uninstall(domains: &Domains, root: &Path, id: &str, revision: &str, instances: &[Instance]) -> Result<UninstalledPackage> {
    if id.starts_with("mono.") { return Err(HostError::new(ErrorCode::PermissionDenied,"Compiled builtins cannot be uninstalled")); }
    if !manifest::valid_name(id) || !manifest::valid_path(id) { return Err(HostError::invalid("Invalid package identity")); }
    let package = package_catalog::get(domains,id,&control())?.ok_or_else(|| HostError::new(ErrorCode::NotFound,"Plugin is not installed"))?;
    if package.revision != revision { return Err(HostError::new(ErrorCode::Conflict,"Plugin revision changed")); }
    if instances.iter().any(|instance| instance.plugin_id == id) {
        return Err(HostError::new(ErrorCode::Conflict,"Close the active plugin before uninstalling"));
    }
    // Resolve and verify the final targets before moving or recursively deleting.
    // A missing code directory may be unregistered to recover a broken install.
    let paths = if regular_directory(root)? {
        let root = fs::canonicalize(root).map_err(unavailable)?;
        let target = root.join(id);
        if regular_directory(&target)? {
            if fs::canonicalize(&target).map_err(unavailable)? != target {
                return Err(HostError::invalid("Package directory escapes the installation root"));
            }
            Some((target,root.join(format!(".uninstalled-{}",uuid::Uuid::new_v4()))))
        } else { None }
    } else { None };
    // File publication stays outside the SQLite transaction. Failed metadata commit
    // restores the verified directory, including constraint or cancellation failures.
    if let Some((target,quarantine)) = &paths { fs::rename(target,quarantine).map_err(unavailable)?; }
    if let Err(error) = package_catalog::forget(domains,PackageKey{id:id.into(),revision:revision.into()},&control()) {
        if let Some((target,quarantine)) = &paths { fs::rename(quarantine,target).map_err(unavailable)?; }
        return Err(error);
    }
    let cleanup_pending = paths.is_some_and(|(_,quarantine)| fs::remove_dir_all(quarantine).is_err());
    Ok(UninstalledPackage {cleanup_pending})
}

fn control()->Control{Control::new(Deadline::after(std::time::Duration::from_secs(5)))}


