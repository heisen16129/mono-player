use super::storage_files::{local as fs,LocalFile as File};
use super::{package,storage::{domain::{Domains,package_catalog},sqlite::Control},requests::Deadline,lifecycle::Lifecycle};

use crate::models::sqlite_domain::PackageInstall;
use std::sync::Mutex;
use crate::models::plugin_host::{ErrorCode, HostError, Result};

use serde::Serialize;
use std::{
    io::{Read, Write},
    path::Path,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InstalledPackage {
    pub plugin_id: String,
    pub revision: String,
}

#[derive(Clone, Copy)]
pub(crate) enum InstallMode<'a> {
    Prepare,
    Commit { expected_revision: Option<&'a str> },
}

fn storage_error(_: std::io::Error) -> HostError {
    HostError::new(
        ErrorCode::Internal,
        "Plugin package storage operation failed",
    )
}

fn directory(path: &Path) -> Result<()> {
    match fs::create_dir(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
            let metadata = fs::symlink_metadata(path).map_err(storage_error)?;
            if metadata.is_dir() && !metadata.file_type().is_symlink() {
                Ok(())
            } else {
                Err(HostError::invalid(
                    "Package directory is not a regular directory",
                ))
            }
        }
        Err(error) => Err(storage_error(error)),
    }
}

fn verify_revision(root:&Path,files:&std::collections::BTreeMap<String,Vec<u8>>)->Result<()>{
    let scope=super::storage_files::TaskFiles::read_scope(root.to_path_buf()).map_err(storage_error)?;
    let mut count=0;
    scope.walk_entries(|path,metadata|{
        if metadata.file_type().is_symlink(){return Err("Existing package revision contains a symlink".into());}
        if metadata.is_dir(){return Ok(());}
        if !metadata.is_file(){return Err("Existing revision contains a special file".into());}
        let relative=path.strip_prefix(root).ok().and_then(Path::to_str).ok_or("Invalid existing revision path")?.replace(char::from(92),"/");
        let expected=files.get(&relative).ok_or("Existing revision contains an unexpected file")?;
        let mut contents=Vec::new();scope.open(path).map_err(|error|error.to_string())?.take(expected.len() as u64+1).read_to_end(&mut contents).map_err(|error|error.to_string())?;
        if &contents!=expected{return Err("Existing package revision failed integrity verification".into());}
        count+=1;Ok(())
    }).map_err(HostError::invalid)?;
    if count!=files.len(){return Err(HostError::invalid("Existing package revision is incomplete"));}
    Ok(())
}
pub(crate) fn install(
    domains: &Domains,
    root: &Path,
    source: &Path,
    state: &super::commands::HostState,
    mode: InstallMode<'_>,
) -> Result<InstalledPackage> {
    if source.extension().and_then(|value| value.to_str()) != Some("mono-plugin") {
        return Err(HostError::invalid("Expected a .mono-plugin archive"));
    }
    let source = File::read(source).map_err(storage_error)?;
    let mut bytes = Vec::new();
    source
        .take(package::MAX_ARCHIVE + 1)
        .read_to_end(&mut bytes)
        .map_err(storage_error)?;
    install_bytes(domains, root, bytes, state, None, mode)
}

pub(crate) fn install_bytes(
    domains: &Domains, root: &Path, bytes: Vec<u8>, state: &super::commands::HostState,
    market_release: Option<(&str, &str)>,
    mode: InstallMode<'_>,
) -> Result<InstalledPackage> {
    let trust=super::manifest::Trust::Untrusted;
    let package=package::inspect(&bytes,trust,env!("CARGO_PKG_VERSION"))?;
    if let InstallMode::Commit { expected_revision: Some(revision) } = mode {
        if package.revision != revision {
            return Err(HostError::new(ErrorCode::Conflict, "Plugin package changed after validation"));
        }
    }
    if let Some((id, version)) = market_release {
        if package.manifest.id != id || package.manifest.version != version {
            return Err(HostError::invalid("Plugin package identity does not match the marketplace release"));
        }
    }
    let previous = package_catalog::get_wait(domains, &package.manifest.id, &Control::new(Deadline::after(std::time::Duration::from_secs(5))))?;
    if let Some(previous) = previous.as_ref().filter(|_| market_release.is_some()) {
        let current = semver::Version::parse(&previous.manifest.version).map_err(|_| HostError::invalid("Invalid installed plugin version"))?;
        let target = semver::Version::parse(&package.manifest.version).map_err(|_| HostError::invalid("Invalid marketplace plugin version"))?;
        if !target.cmp_precedence(&current).is_gt() {
            return Err(HostError::new(ErrorCode::Conflict, "This marketplace release is not newer than the installed plugin"));
        }
    }
    if matches!(mode, InstallMode::Prepare) {
        return Ok(InstalledPackage { plugin_id: package.manifest.id, revision: package.revision });
    }
    let lifecycle = &state.lifecycle;
    if lifecycle.lock().map_err(|_| HostError::new(ErrorCode::ServiceUnavailable, "Plugin lifecycle is unavailable"))?
        .snapshot().iter().any(|instance| instance.plugin_id == package.manifest.id && !instance.host_owned)
    {
        return Err(HostError::new(ErrorCode::Conflict, "Stop this plugin before replacing its package"));
    }
    if let Some(previous) = previous {
        super::node_runtime::automatic::stop(state,&previous.manifest.id,&previous.revision,Deadline::after(std::time::Duration::from_secs(30)))?;
    }
    {
        let mut life = lifecycle.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Plugin lifecycle is unavailable"))?;
        if let Some(instance) = life.snapshot().into_iter().find(|instance| instance.plugin_id == package.manifest.id && instance.host_owned) {
            super::host_js::retire(state, &mut life, &instance.plugin_id, &instance.revision)?;
        }
        if life.snapshot().iter().any(|instance| instance.plugin_id == package.manifest.id) {
            return Err(HostError::new(ErrorCode::Conflict, "Stop this plugin before replacing its package"));
        }
    }
    directory(root)?;
    let plugin_root = root.join(&package.manifest.id);
    directory(&plugin_root)?;
    let destination = plugin_root.join(&package.revision);
    if fs::try_exists(&destination).map_err(storage_error)? {
        verify_revision(&destination, &package.files)?;
        super::archive::persist(&plugin_root, &package.revision, &bytes)?;
        // Retrying after a crash between rename and metadata commit repairs
        // only the missing registration. An identical reinstall preserves grants.
        commit(domains,lifecycle,PackageInstall{manifest:package.manifest.clone(),revision:package.revision.clone(),trust,preserve_same:true})?;
        return Ok(InstalledPackage {
            plugin_id: package.manifest.id,
            revision: package.revision,
        });
    }
    let staging = plugin_root.join(format!(".staging-{}", uuid::Uuid::new_v4()));
    fs::create_dir(&staging).map_err(storage_error)?;
    let result = (|| {
        for (name, contents) in &package.files {
            let relative = Path::new(name);
            let mut parent = staging.clone();
            if let Some(parts) = relative.parent() {
                for part in parts.components() {
                    parent.push(part);
                    directory(&parent)?;
                }
            }
            let mut file = File::open(staging.join(relative),true,true)
                .map_err(storage_error)?;
            file.write_all(contents).map_err(storage_error)?;
            file.sync_all().map_err(storage_error)?;
        }
        super::archive::persist(&plugin_root, &package.revision, &bytes)?;
        fs::rename(&staging, &destination).map_err(storage_error)?;
        commit(domains,lifecycle,PackageInstall{manifest:package.manifest.clone(),revision:package.revision.clone(),trust,preserve_same:false})?;
        Ok(InstalledPackage {
            plugin_id: package.manifest.id,
            revision: package.revision,
        })
    })();
    // This path is generated inside a directory owned by this installation.
    // Never remove the immutable destination, including on database failure.
    if fs::try_exists(&staging).unwrap_or(false) {
        let _ = fs::remove_dir_all(&staging);
    }
    result
}

fn commit(domains:&Domains,lifecycle:&Mutex<Lifecycle>,input:PackageInstall)->Result<()>{
 let life=lifecycle.lock().map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Plugin lifecycle is unavailable"))?;
 if life.snapshot().iter().any(|instance|instance.plugin_id==input.manifest.id){return Err(HostError::new(ErrorCode::Conflict,"Stop this plugin before replacing its package"));}
 package_catalog::install(domains,input,&Control::new(Deadline::after(std::time::Duration::from_secs(5))))
}


