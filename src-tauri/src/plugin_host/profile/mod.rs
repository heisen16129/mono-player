//! Host-owned profile composition. Documents cannot choose code or grant capabilities.
pub(crate) mod packages;
pub(crate) mod commands;
mod files;
pub(crate) mod watch;
pub(crate) mod native;
mod include;
mod bundles;
mod catalog;
#[cfg(windows)]
pub(crate) use catalog::cli_profiles;
pub(crate) mod reload;
pub(crate) use catalog::{ProfileCatalog, ActiveProfile, web_names};
pub(crate) use bundles::{BundleRef, BundleMount};
pub(crate) use include::{IncludeRef, IncludeBranch, Placement};
pub(crate) use files::ProfileFiles;
use crate::models::plugin_host::{HostError, Manifest, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

pub(crate) const MAX_BYTES: usize = 64 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Document {
    pub schema_version: u32,
    pub patches: Vec<Patch>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hosts: Vec<HostPatch>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub includes: Vec<IncludeRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bundles: Vec<BundleRef>,
}
impl Default for Document {
    fn default() -> Self { Self { schema_version: 1, patches: Vec::new(), hosts: Vec::new(), includes: Vec::new(), bundles: Vec::new() } }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct HostPatch { pub id: String, pub disabled: bool }

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Patch {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disabled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub config: Option<Value>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Entry {
    pub id: String,
    pub name: String,
    pub optional: bool,
    #[serde(default)]
    pub disabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub config: Option<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Layer {
    schema_version: u32,
    entries: Vec<Entry>,
    #[serde(default)]
    required_hosts: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Profile {
    pub name: String,
    pub include_id: &'static str,
    pub document: Document,
    pub entries: Vec<Entry>,
    pub host_entries: Vec<Entry>,
    pub includes: Vec<IncludeBranch>,
    pub placements: Vec<Placement>,
    pub snapshot: Value,
    pub bundles: Vec<BundleMount>,
}
impl Profile {
    pub(crate) fn entry(&self, id: &str) -> &Entry {
        self.entries.iter().find(|entry| entry.id == id).expect("validated profile catalog")
    }
}

fn invalid(message: impl Into<String>) -> HostError { HostError::invalid(&message.into()) }

pub(crate) fn parse(text: &str) -> Result<Document> {
    if text.len() > MAX_BYTES { return Err(invalid("Profile exceeds 64 KiB")); }
    serde_json::from_str(text).map_err(|error| invalid(format!("Invalid profile document at line {}, column {}", error.line(), error.column())))
}

fn config(value: &Value, depth: usize) -> bool {
    if depth > 16 { return false; }
    match value {
        Value::Object(values) => values.iter().all(|(key, value)| {
            !["__jsExpr", "__proto__", "prototype", "constructor"].contains(&key.as_str()) && config(value, depth + 1)
        }),
        Value::Array(values) => values.iter().all(|value| config(value, depth + 1)),
        _ => true,
    }
}

fn compose_base(mut document: Document, manifests: &[Manifest], profile_name: &str, source: &str, web: bool) -> Result<Profile> {
    // Older profiles keep the same explicit enabled/disabled choice.
    for entry in &mut document.hosts {
        if entry.id == super::runtime_log::FORMER_SERVICE { entry.id = super::runtime_log::SERVICE.into(); }
    }
    if document.schema_version != 1 { return Err(invalid("Unsupported desktop profile version")); }
    if serde_json::to_vec(&document).map_err(|_| invalid("Invalid profile"))?.len() > MAX_BYTES {
        return Err(invalid("Profile exceeds 64 KiB"));
    }
    let layer: Layer = serde_json::from_str(source).map_err(|error| invalid(format!("Invalid builtin profile {profile_name}: {error}")))?;
    if layer.schema_version != 1 { return Err(invalid("Unsupported compiled profile layer")); }
    let mut entries = layer.entries;
    let supported = |id: &str| !web || !matches!(id, "mono.desktop-lyrics" | "mono.window-controls-ui");
    let mut ids = HashSet::new();
    for entry in &entries {
        if entry.id != entry.name || !ids.insert(&entry.id) || !supported(&entry.id)
            || !manifests.iter().any(|manifest| manifest.id == entry.id)
            || (entry.disabled && !entry.optional) {
            return Err(invalid(format!("Invalid compiled profile entry: {}", entry.id)));
        }
    }
    if ids.len() != manifests.iter().filter(|manifest| supported(&manifest.id)).count() {
        return Err(invalid("Profile and platform builtin module catalogs differ"));
    }
    let mut patched = HashSet::new();
    for patch in document.patches.iter().filter(|patch| !super::retired_reporting_builtin(&patch.id)) {
        if !patched.insert(&patch.id) { return Err(invalid(format!("Duplicate profile patch: {}", patch.id))); }
        let entry = entries.iter_mut().find(|entry| entry.id == patch.id)
            .ok_or_else(|| invalid(format!("Unknown profile entry: {}", patch.id)))?;
        if patch.disabled == Some(true) && !entry.optional {
            return Err(invalid(format!("Required profile entry cannot be disabled: {}", patch.id)));
        }
        if let Some(disabled) = patch.disabled { entry.disabled = disabled; }
        if let Some(value) = &patch.config {
            if !value.is_object() || !config(value, 0) { return Err(invalid(format!("Invalid config for profile entry: {}", patch.id))); }
            entry.config = Some(value.clone());
        }
    }
    let mut host_entries = native::entries(web)?;
    for id in layer.required_hosts {
        let entry = host_entries.iter_mut().find(|entry| entry.id == id)
            .ok_or_else(|| invalid(format!("Unknown required host entry: {id}")))?;
        entry.optional = false;
        entry.disabled = false;
    }
    let mut patched = HashSet::new();
    for patch in document.hosts.iter().filter(|patch| !super::retired_reporting_builtin(&patch.id)) {
        if !patched.insert(&patch.id) { return Err(invalid("Duplicate host profile entry")); }
        let entry = host_entries.iter_mut().find(|entry| entry.id == patch.id).ok_or_else(|| invalid("Unknown compiled host entry"))?;
        if patch.disabled && !entry.optional { return Err(invalid("Required host entry cannot be disabled")); }
        entry.disabled = patch.disabled;
    }
    let snapshot = serde_json::json!({"document":document,"files":[]});
    Ok(Profile { name: profile_name.into(), include_id: "include", document, entries, host_entries, includes: Vec::new(), placements: Vec::new(), snapshot, bundles:Vec::new() })
}

pub(crate) fn resolve(files: &ProfileFiles, storage: &impl packages::CatalogSource, packages: Option<&std::path::Path>, document: Document) -> Result<Profile> {
    let profile = files.compose_sources(document, &super::builtins::catalog(super::builtins::BuiltinScope::Application)?)?;
    let snapshot=storage.snapshot()?;
    let profile = bundles::expand(profile, &snapshot, packages)?;
    super::builtins::validate_profile_snapshot(&snapshot, &profile)?;
    Ok(profile)
}

pub(crate) fn save(files: &ProfileFiles, storage: &impl packages::CatalogSource, packages: Option<&std::path::Path>, content: &str) -> Result<Profile> {
    let snapshot=storage.snapshot()?;
    let profile = resolve(files, &snapshot, packages, parse(content)?)?;
    files.write(&profile.document)?;
    Ok(profile)
}


// Revalidate the selected profile against the currently authorized catalog.
// Selection and reload must both keep checking the installed package revision,
// trust, desired state, data version, and availability of required services.
fn validate_selection(profile: &Profile, storage: &impl packages::CatalogSource) -> Result<()> {
    use crate::{models::plugin_host::{DesiredState, ErrorCode}, plugin_host::manifest::Trust};
    let snapshot = storage.snapshot()?;
    super::builtins::validate_profile_snapshot(&snapshot, profile)?;
    for bundle in profile.bundles.iter().filter(|bundle| bundle.enabled) {
        let package = snapshot.get(&bundle.package_id)?.ok_or_else(|| HostError::new(ErrorCode::NotFound, "Bundle package is not installed"))?;
        if package.revision != bundle.revision {
            return Err(HostError::new(ErrorCode::Conflict, "Bundle package revision changed"));
        }
        if package.trust != Trust::TrustedExternal {
            return Err(HostError::new(ErrorCode::PermissionDenied, "Bundle requires host-established external trust"));
        }
        if package.desired != DesiredState::Enabled {
            return Err(HostError::new(ErrorCode::PluginDisabled, "Bundle package is disabled"));
        }
        if package.data_version != package.manifest.data_version {
            return Err(HostError::new(ErrorCode::Conflict, "Bundle package data migration is required"));
        }
    }
    Ok(())
}
