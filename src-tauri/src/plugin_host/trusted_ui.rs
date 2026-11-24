use super::{archive, lifecycle::Lifecycle, manifest::Trust, package::VerifiedPackage, repository};
use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Result, Runtime};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::{BTreeMap, HashMap}, path::Path};

pub(crate) const EXECUTE: &str = "runtime.ui.execute";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Build {
    format: String,
    entry: String,
    styles: Vec<String>,
    shared_dependencies: BTreeMap<String, String>,
    files: BTreeMap<String, String>,
}



impl Build {
    fn inspect(package: &VerifiedPackage) -> Result<Self> {
        let raw = package.files.get("ui-build.json").ok_or_else(|| HostError::invalid("UI build descriptor is missing"))?;
        let build: Self = serde_json::from_slice(raw).map_err(|_| HostError::invalid("Invalid UI build descriptor"))?;
        let mut names = vec!["ui.mjs".to_string()];
        if build.styles == ["ui.css"] { names.push("ui.css".into()); }
        else if !build.styles.is_empty() { return Err(HostError::invalid("Invalid UI styles")); }
        names.sort();
        if build.format != "mono-ui-factory-v1" || build.entry != "ui.mjs"
            || build.files.keys().cloned().collect::<Vec<_>>() != names
            || build.shared_dependencies.keys().map(String::as_str).collect::<Vec<_>>() != ["@deepseek-ai/cordis", "vue"]
            || build.shared_dependencies.values().any(|version| version.is_empty() || version.len() > 128) {
            return Err(HostError::invalid("Unsupported UI build"));
        }
        for (name, expected) in &build.files {
            let bytes = package.files.get(name).ok_or_else(|| HostError::invalid("UI resource is missing"))?;
            if *expected != format!("{:x}", Sha256::digest(bytes)) { return Err(HostError::invalid("UI resource integrity check failed")); }
        }
        Ok(build)
    }
}

pub(crate) struct Prepared { package: VerifiedPackage, build: Build, grants: Vec<String> }
struct Cached { prepared: Prepared, bytes: usize }
#[derive(Default)]
pub(crate) struct Registry { instances: HashMap<String, Cached>, bytes: usize }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Admission {
    plugin_id: String, module_id: String, instance_id: String, package_revision: String,
    runtime: &'static str, trust: &'static str, build: Build,
}

pub(crate) fn prepare(db: &impl crate::plugin_host::repository::Catalog, root: &Path, plugin_id: &str, module_id: &str) -> Result<Prepared> {
    prepare_with_pins(db, root, plugin_id, module_id, &[])
}

fn prepare_with_pins(db: &impl crate::plugin_host::repository::Catalog, root: &Path, plugin_id: &str, module_id: &str, pins: &[(&str, &str)]) -> Result<Prepared> {
    let stored = repository::get(db, plugin_id)?.ok_or_else(|| HostError::new(ErrorCode::NotFound, "UI plugin is not installed"))?;
    if stored.trust != Trust::TrustedExternal || !pins.iter().any(|(id, revision)| *id == plugin_id && *revision == stored.revision) {
        return Err(HostError::new(ErrorCode::PermissionDenied, "UI package revision has not been reviewed by the host"));
    }
    if stored.desired != DesiredState::Enabled { return Err(HostError::new(ErrorCode::PluginDisabled, "UI plugin is not enabled")); }
    if !stored.grants.iter().any(|grant| grant == EXECUTE) { return Err(HostError::new(ErrorCode::PermissionDenied, "UI execution permission is not granted")); }
    if stored.data_version != stored.manifest.data_version { return Err(HostError::new(ErrorCode::Conflict, "UI plugin data migration is required")); }
    if stored.manifest.modules.len() != 1 || stored.manifest.modules[0].runtime != Runtime::TrustedWeb
        || stored.manifest.modules[0].id != module_id || stored.manifest.modules[0].entry != "ui.mjs"
        || !stored.manifest.modules[0].provides.is_empty() {
        return Err(HostError::new(ErrorCode::Unsupported, "UI admission requires one presentation module without service exports"));
    }
    let package = archive::load_with_trust(root, plugin_id, &stored.revision, Trust::TrustedExternal)?;
    if package.manifest != stored.manifest { return Err(HostError::invalid("UI manifest does not match the verified archive")); }
    let build = Build::inspect(&package)?;
    Ok(Prepared { package, build, grants: stored.grants })
}

impl Registry {
    pub(crate) fn start(&mut self, lifecycle: &mut Lifecycle, prepared: Prepared) -> Result<Admission> {
        let bytes = prepared.package.files.values().map(Vec::len).sum::<usize>();
        if self.instances.len() >= 16 || self.bytes + bytes > 128 * 1024 * 1024 {
            return Err(HostError::new(ErrorCode::ServiceUnavailable, "UI resource budget exceeded"));
        }
        let instance = lifecycle.start(&prepared.package.manifest.id, &prepared.package.revision, prepared.grants.iter().cloned().collect())?;
        let admission = Admission { plugin_id: instance.plugin_id, instance_id: instance.instance_id.clone(), package_revision: instance.revision,
            module_id: prepared.package.manifest.modules[0].id.clone(), runtime: "trusted-web", trust: "trusted-external", build: prepared.build.clone() };
        self.instances.insert(instance.instance_id, Cached { prepared, bytes }); self.bytes += bytes;
        Ok(admission)
    }

    pub(crate) fn read(&self, db: &impl crate::plugin_host::repository::Catalog, lifecycle: &Lifecycle, plugin_id: &str, instance_id: &str, revision: &str, module_id: &str, name: &str) -> Result<Vec<u8>> {
        let instance = lifecycle.authorize(plugin_id, instance_id, Some(EXECUTE))?;
        let cached = self.instances.get(instance_id).ok_or_else(|| HostError::new(ErrorCode::PluginDisabled, "UI instance is not active"))?;
        let package = &cached.prepared.package;
        let stored = repository::get(db, plugin_id)?.ok_or_else(|| HostError::new(ErrorCode::PluginDisabled, "UI package was removed"))?;
        if instance.revision != revision || package.revision != revision || package.manifest.id != plugin_id
            || package.manifest.modules[0].id != module_id || stored.revision != revision || stored.manifest != package.manifest
            || stored.trust != Trust::TrustedExternal || stored.desired != DesiredState::Enabled
            || stored.data_version != stored.manifest.data_version || !stored.grants.iter().any(|grant| grant == EXECUTE) {
            return Err(HostError::new(ErrorCode::PluginDisabled, "UI package identity or authorization changed"));
        }
        if !cached.prepared.build.files.contains_key(name) { return Err(HostError::new(ErrorCode::PermissionDenied, "Resource is outside the UI build")); }
        Ok(package.files[name].clone())
    }

    pub(crate) fn release(&mut self, instance_id: &str) {
        if let Some(cached) = self.instances.remove(instance_id) { self.bytes -= cached.bytes; }
    }
    pub(crate) fn reset(&mut self, lifecycle: &mut Lifecycle) -> Result<()> {
        let instances = lifecycle.snapshot();
        for id in self.instances.keys().cloned().collect::<Vec<_>>() {
            if let Some(instance) = instances.iter().find(|instance| instance.instance_id == id) {
                lifecycle.request_stop(&instance.plugin_id, &id)?; lifecycle.stopped(&instance.plugin_id, &id)?;
            }
            self.release(&id);
        }
        Ok(())
    }
}
