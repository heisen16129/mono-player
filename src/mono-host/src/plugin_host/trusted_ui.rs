use super::{archive, lifecycle::Lifecycle, manifest::Trust, package::VerifiedPackage, repository};
use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Manifest, Result, Runtime, ServiceRequirement};
use serde::Serialize;
use std::{collections::HashMap, path::Path};

pub use super::ui_build::EXECUTE;
use super::ui_build::Build;

pub struct Prepared { package: VerifiedPackage, build: Build, grants: Vec<String>, module_id: String, trust: Trust, install_order: i64 }
struct Cached { prepared: Prepared, bytes: usize }
#[derive(Default)]
pub struct Registry { instances: HashMap<String, Cached>, bytes: usize }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Admission {
    plugin_id: String, module_id: String, instance_id: String, package_revision: String,
    runtime: &'static str, trust: Trust, build: Build, manifest: Manifest, install_order: i64,
}

pub fn prepare(
    db: &impl repository::Catalog, root: &Path, plugin_id: &str, module_id: &str, expected_revision: &str,
) -> Result<Prepared> {
    let stored = repository::get(db, plugin_id)?.ok_or_else(|| HostError::new(ErrorCode::NotFound, "Client plugin is not installed"))?;
    if stored.revision != expected_revision {
        return Err(HostError::new(ErrorCode::Conflict, "Client package revision changed"));
    }
    if stored.trust == Trust::Builtin || stored.desired != DesiredState::Enabled {
        return Err(HostError::new(ErrorCode::PluginDisabled, "External Client plugin is not enabled"));
    }
    if !stored.grants.iter().any(|grant| grant == EXECUTE) {
        return Err(HostError::new(ErrorCode::PermissionDenied, "Client execution permission is not granted"));
    }
    if stored.data_version != stored.manifest.data_version {
        return Err(HostError::new(ErrorCode::Conflict, "Client plugin data migration is required"));
    }
    let module = stored.manifest.modules.iter()
        .find(|module| module.runtime == Runtime::Client && module.id == module_id)
        .ok_or_else(|| HostError::new(ErrorCode::Unsupported, "The requested module is not an external Client module"))?;
    check_client_requirements(db, &module.requires)?;
    let package = archive::load_with_trust(root, plugin_id, &stored.revision, stored.trust)?;
    if package.manifest != stored.manifest {
        return Err(HostError::invalid("Client manifest does not match the verified archive"));
    }
    let build = Build::inspect(&package)?;
    let install_order = db.batch(|session| {
        session.optional("SELECT rowid FROM plugin_host_packages WHERE id=?1 AND revision=?2",
            rusqlite::params![plugin_id, expected_revision], |row| row.get::<_, i64>(0))?
            .ok_or_else(|| HostError::new(ErrorCode::Conflict, "Client package revision changed"))
    })?;
    Ok(Prepared { package, build, grants: stored.grants, module_id: module_id.into(), trust: stored.trust, install_order })
}

fn check_client_requirements(db: &impl repository::Catalog, requirements: &[ServiceRequirement]) -> Result<()> {
    if requirements.iter().all(|requirement| requirement.optional) { return Ok(()); }
    let packages = db.batch(|session| {
        let rows = session.query("SELECT manifest,revision,trust,desired,data_version,grants FROM plugin_host_packages WHERE desired='enabled'",
            [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?)))?;
        Ok(repository::package::decode_list(rows))
    })?;
    for requirement in requirements.iter().filter(|requisite| !requisite.optional) {
        let range = semver::VersionReq::parse(&requirement.version).map_err(|_| HostError::invalid("Invalid Client dependency version"))?;
        let provider = packages.iter().filter(|pkg| pkg.data_version == pkg.manifest.data_version)
            .flat_map(|pkg| pkg.manifest.modules.iter().filter(move |module| {
                module.runtime == Runtime::Client
                    && (pkg.trust == Trust::Builtin || pkg.grants.iter().any(|grant| grant == EXECUTE))
            }))
            .flat_map(|module| &module.provides)
            .find(|service| service.service_id == requirement.service_id);
        let Some(provider) = provider else {
            return Err(HostError::new(ErrorCode::ServiceUnavailable, format!("Missing Client service: {}", requirement.service_id)));
        };
        if !semver::Version::parse(&provider.version).is_ok_and(|version| range.matches(&version)) {
            return Err(HostError::new(ErrorCode::Unsupported, format!("Incompatible Client service: {}", requirement.service_id)));
        }
    }
    Ok(())
}

impl Registry {
    /// Only host-admitted instance IDs can identify a Client RPC consumer.
    pub fn consumer_module(
        &self, lifecycle: &Lifecycle, binding: &super::gateway::Binding,
    ) -> Result<Option<String>> {
        let Some(cached) = self.instances.get(&binding.instance_id) else { return Ok(None); };
        let instance = lifecycle.authorize(&binding.plugin_id, &binding.instance_id, Some(EXECUTE))?;
        if instance.revision != binding.revision || cached.prepared.package.revision != binding.revision
            || cached.prepared.package.manifest.id != binding.plugin_id {
            return Err(HostError::new(ErrorCode::PermissionDenied, "Client consumer identity changed"));
        }
        Ok(Some(cached.prepared.module_id.clone()))
    }

    pub fn start_with_owner(&mut self, lifecycle: &mut Lifecycle, prepared: Prepared, owner: Option<&str>, window:Option<&str>) -> Result<Admission> {
        let bytes = prepared.package.files.values().map(Vec::len).sum::<usize>();
        if self.instances.len() >= 16 || self.bytes + bytes > 128 * 1024 * 1024 {
            return Err(HostError::new(ErrorCode::ServiceUnavailable, "UI resource budget exceeded"));
        }
        let id = &prepared.package.manifest.id;
        let revision = &prepared.package.revision;
        let grants = prepared.grants.iter().cloned().collect();
        let instance = match owner {
            Some(owner) => lifecycle.start_for_owner(id, revision, grants, owner, false, false)?,
            None => lifecycle.start_window(id,revision,grants,window.ok_or_else(||HostError::invalid("Native window required"))?)?,
        };
        let admission = Admission { plugin_id: instance.plugin_id, instance_id: instance.instance_id.clone(), package_revision: instance.revision,
            module_id: prepared.module_id.clone(), runtime: "client", trust: prepared.trust, build: prepared.build.clone(), manifest: prepared.package.manifest.clone(), install_order: prepared.install_order };
        self.instances.insert(instance.instance_id, Cached { prepared, bytes }); self.bytes += bytes;
        Ok(admission)
    }

    pub fn read(&self, db: &impl crate::plugin_host::repository::Catalog, lifecycle: &Lifecycle, plugin_id: &str, instance_id: &str, revision: &str, module_id: &str, name: &str) -> Result<Vec<u8>> {
        let instance = lifecycle.authorize(plugin_id, instance_id, Some(EXECUTE))?;
        let cached = self.instances.get(instance_id).ok_or_else(|| HostError::new(ErrorCode::PluginDisabled, "UI instance is not active"))?;
        let package = &cached.prepared.package;
        let stored = repository::get(db, plugin_id)?.ok_or_else(|| HostError::new(ErrorCode::PluginDisabled, "UI package was removed"))?;
        if instance.revision != revision || package.revision != revision || package.manifest.id != plugin_id
            || cached.prepared.module_id != module_id || stored.revision != revision || stored.manifest != package.manifest
            || stored.trust != cached.prepared.trust || stored.desired != DesiredState::Enabled
            || stored.data_version != stored.manifest.data_version || !stored.grants.iter().any(|grant| grant == EXECUTE) {
            return Err(HostError::new(ErrorCode::PluginDisabled, "UI package identity or authorization changed"));
        }
        if !cached.prepared.build.files.contains_key(name) { return Err(HostError::new(ErrorCode::PermissionDenied, "Resource is outside the UI build")); }
        Ok(package.files[name].clone())
    }

    pub fn release(&mut self, instance_id: &str) {
        if let Some(cached) = self.instances.remove(instance_id) { self.bytes -= cached.bytes; }
    }
    pub fn prune(&mut self, lifecycle: &Lifecycle) {
        for id in self.instances.keys().cloned().collect::<Vec<_>>() {
            if lifecycle.instance(&id).is_none() { self.release(&id); }
        }
    }

    pub fn reset_window(&mut self, lifecycle: &mut Lifecycle,window:&str) -> Result<()> {
        let instances = lifecycle.snapshot();
        for id in self.instances.keys().cloned().collect::<Vec<_>>() {
            if let Some(instance) = instances.iter().find(|instance| instance.instance_id == id) {
                if instance.window_id.as_deref()!=Some(window) { continue; }
                lifecycle.request_stop(&instance.plugin_id, &id)?; lifecycle.stopped(&instance.plugin_id, &id)?;
            }
            self.release(&id);
        }
        Ok(())
    }
}
