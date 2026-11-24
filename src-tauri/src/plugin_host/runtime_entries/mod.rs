//! One read model for configured entries and actual runtime identities.
pub(crate) mod commands;
use super::{builtins, lifecycle::Instance, manifest::Trust, profile::Profile, repository::Package};
use crate::models::plugin_host::{DesiredState, Result, Runtime};
use serde::Serialize;

pub(crate) fn changed(app: &tauri::AppHandle) { super::plugin_manager_service::changed(app); super::sources_remote::changed(app); }

#[derive(Default)]
pub(crate) struct Notifier(std::sync::OnceLock<Box<dyn Fn() + Send + Sync>>);

impl Notifier {
    pub(crate) fn bind_notifier(&self, notify: impl Fn() + Send + Sync + 'static) {
        let _ = self.0.set(Box::new(notify));
    }

    pub(crate) fn changed(&self) {
        if let Some(notify) = self.0.get() {
            notify();
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RuntimeEntry {
    pub entry_id: String,
    pub source: Option<String>,
    pub package: Package,
    pub installed: bool,
    pub configured_enabled: bool,
    pub state: String,
    pub instances: Vec<Instance>,
}

pub(crate) fn snapshot(mut packages: Vec<Package>, instances: Vec<Instance>, profile: &Profile) -> Result<Vec<RuntimeEntry>> {
    use builtins::BuiltinScope::{Application, Desktop, Startup, Tray};

    let builtin_entries: Vec<_> = builtins::entry_catalog(Application)?
        .into_iter().chain(super::profile::native::catalog()?).collect();
    let mut builtin_ids: std::collections::HashSet<_> =
        builtin_entries.iter().map(|(manifest, _)| manifest.id.clone()).collect();
    for scope in [Startup, Tray, Desktop] {
        builtin_ids.extend(builtins::entry_catalog(scope)?.into_iter().map(|(manifest, _)| manifest.id));
    }
    packages.retain(|package| package.trust != Trust::Builtin || builtin_ids.contains(&package.manifest.id));
    let installed: std::collections::HashSet<_> = packages.iter().map(|package| package.manifest.id.clone()).collect();
    for (manifest, revision) in builtin_entries {
        if installed.contains(&manifest.id) { continue; }
        packages.push(Package { data_version: manifest.data_version, manifest, revision,
            trust: Trust::Builtin, desired: DesiredState::Enabled, grants: Vec::new() });
    }
    packages.sort_by(|a, b| a.manifest.id.cmp(&b.manifest.id));
    Ok(packages.into_iter().map(|package| {
        let id = &package.manifest.id;
        let configured_enabled = package.desired == DesiredState::Enabled
            && !profile.entries.iter().any(|entry| entry.id == *id && entry.disabled)
            && !profile.host_entries.iter().any(|entry| entry.id == *id && entry.disabled)
            && !profile.nodes.iter().any(|entry| entry.id == *id && entry.disabled);
        let owners: Vec<_> = instances.iter().filter(|instance| instance.plugin_id == *id).cloned().collect();
        let current = owners.iter().find(|instance| instance.revision == package.revision);
        let state = if let Some(instance) = current {
            serde_json::to_value(instance.state).ok().and_then(|value| value.as_str().map(str::to_owned)).unwrap()
        } else if !owners.is_empty() { "stale".into() }
        else { "not-loaded".into() };
        let prefix = if profile.entries.iter().any(|entry| entry.id == *id) { "include" }
            else if package.trust == Trust::Builtin && package.manifest.modules.iter().any(|module| module.runtime == Runtime::Rust) { "include:host" }
            else if package.manifest.modules.iter().any(|module| module.runtime == Runtime::Node) { "include:node" }
            else { "include:installed" };
        RuntimeEntry { entry_id: profile.placements.iter().find(|entry|entry.package_id==*id).map(|entry|entry.entry_id.clone()).unwrap_or_else(||format!("{prefix}:{id}")),
            source: profile.placements.iter().find(|entry|entry.package_id==*id).map(|entry|entry.source.clone()), installed: installed.contains(id), package,
            configured_enabled, state, instances: owners }
    }).collect())
}


