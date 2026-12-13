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
    pub nodes: Vec<NodeEntry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hosts: Vec<HostPatch>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub includes: Vec<IncludeRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bundles: Vec<BundleRef>,
}
impl Default for Document {
    fn default() -> Self { Self { schema_version: 1, patches: Vec::new(), nodes: Vec::new(), hosts: Vec::new(), includes: Vec::new(), bundles: Vec::new() } }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct HostPatch { pub id: String, pub disabled: bool }

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NodeEntry {
    pub id: String,
    pub revision: String,
    #[serde(default)]
    pub disabled: bool,
}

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
    pub nodes: Vec<NodeEntry>,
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

fn validate_nodes(nodes: &[NodeEntry]) -> Result<()> {
    let mut node_ids = HashSet::new();
    if nodes.len() > 32 { return Err(invalid("Profile supports at most 32 Node entries")); }
    for node in nodes {
        if node.id.starts_with("mono.") || node.id.is_empty() || node.id.len() > 128
            || !node.id.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b".-_".contains(&byte))
            || !node_ids.insert(&node.id) || node.revision.len() != 64
            || !node.revision.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)) {
            return Err(invalid("Invalid or duplicate Node profile entry"));
        }
    }
    Ok(())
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
    validate_nodes(&document.nodes)?;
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
    let nodes = document.nodes.clone();
    let snapshot = serde_json::json!({"document":document,"files":[]});
    Ok(Profile { name: profile_name.into(), include_id: "include", document, entries, host_entries, nodes, includes: Vec::new(), placements: Vec::new(), snapshot, bundles:Vec::new() })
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
    validate_selection(&profile, &snapshot)?;
    files.write(&profile.document)?;
    Ok(profile)
}

fn validate_selection(profile: &Profile, storage: &impl packages::CatalogSource) -> Result<()> {
    let snapshot=storage.snapshot()?;
    for node in profile.nodes.iter().filter(|node| !node.disabled) {
        let package=snapshot.get(&node.id)?.ok_or_else(||crate::models::plugin_host::HostError::new(crate::models::plugin_host::ErrorCode::NotFound,"Plugin package is not installed"))?;
        crate::plugin_host::node_runtime::background::validate_node_package(package, &node.revision)?;
    }
    Ok(())
}




#[cfg(test)]
mod retired_reporting_tests {
    use super::*;

    #[test]
    fn old_log_overrides_do_not_block_settings_or_reenable_the_service() {
        let source = catalog::builtin_source(false, "all").unwrap();
        let manifests = super::super::builtins::catalog(super::super::builtins::BuiltinScope::Application).unwrap();
        let old = parse(r#"{"schemaVersion":1,"patches":[{"id":"mono.log-reporting","disabled":false}],"hosts":[{"id":"mono.log-reporting-host-service","disabled":false}]}"#).unwrap();
        let profile = compose_base(old, &manifests, "all", source, false).unwrap();
        assert!(profile.entries.iter().any(|entry| entry.id == "mono.runtime-log"));
        assert!(profile.host_entries.iter().any(|entry| entry.id == "mono.log-host-service"));
        assert!(!profile.entries.iter().chain(&profile.host_entries).any(|entry| super::super::retired_reporting_builtin(&entry.id)));

        let legacy = parse(r#"{"schemaVersion":1,"patches":[],"hosts":[{"id":"mono.runtime-log-host-service","disabled":true}]}"#).unwrap();
        let migrated = compose_base(legacy, &manifests, "all", source, false).unwrap();
        assert!(migrated.host_entries.iter().any(|entry| entry.id == super::super::runtime_log::SERVICE && entry.disabled));

        let unknown = parse(r#"{"schemaVersion":1,"patches":[{"id":"mono.unknown-plugin","disabled":false}]}"#).unwrap();
        assert!(compose_base(unknown, &manifests, "all", source, false).is_err());
    }
}
