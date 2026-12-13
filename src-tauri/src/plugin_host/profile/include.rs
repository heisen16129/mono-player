//! File-driven configuration trees. This layer never resolves executable code.
use super::{invalid, Entry, NodeEntry, Patch, Profile, ProfileFiles};
use crate::models::plugin_host::Result;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::{HashSet, BTreeMap}, path::{Component, Path, PathBuf}};
mod yaml;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct IncludeRef {
    pub id: String,
    pub path: String,
    #[serde(default)] pub disabled: bool,
    #[serde(default)] pub patches: Vec<Patch>,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct IncludeBranch { pub entry_id: String, pub source: String }
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Placement { pub package_id: String, pub entry_id: String, pub source: String }
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Row {
    id: String, name: String,
    #[serde(default)] disabled: bool,
    config: Option<Value>, revision: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Options { path: String, #[serde(default)] patches: Vec<Patch> }

pub(super) fn id(value: &str) -> bool {
    !value.is_empty() && value.len() <= 128 && value.as_bytes()[0].is_ascii_alphanumeric()
        && value.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"._-".contains(&byte))
}
fn relative(base: &Path, input: &str) -> Result<PathBuf> {
    if input.contains(':') || input.chars().any(char::is_control) || Path::new(input).is_absolute() {
        return Err(invalid("Include requires a relative configuration path"));
    }
    let mut result = base.to_path_buf();
    for part in Path::new(input).components() {
        match part {
            Component::Normal(value) => result.push(value),
            Component::CurDir => {},
            Component::ParentDir if result.pop() => {},
            _ => return Err(invalid("Include path escapes its configuration root")),
        }
    }
    if !matches!(result.extension().and_then(|value| value.to_str()), Some("json" | "yml" | "yaml")) {
        return Err(invalid("Include supports JSON/YAML configuration files only"));
    }
    Ok(result)
}
fn rows(path: &Path, text: &str) -> Result<Vec<Row>> {
    if path.extension().and_then(|value| value.to_str()) == Some("json") {
        return serde_json::from_str(text).map_err(|error| invalid(format!("Invalid JSON at line {}, column {}", error.line(), error.column())));
    }
    let value = yaml::parse(text).map_err(|error| invalid(format!("Invalid YAML: {error}")))?;
    if !value.is_array() { return Err(invalid("YAML Include must contain an entry array; use [] for an empty tree")); }
    // The bounded pass above rejects alias expansion before the typed pass,
    // which preserves YAML line/column information for malformed entry fields.
    serde_yaml::from_str(text).map_err(|error| invalid(format!("Invalid YAML entry list: {error}")))
}

enum Source<'a> {
    Desktop(&'a ProfileFiles),
    Bundle { files: &'a BTreeMap<String,Vec<u8>>, prefix: &'a str, owner: &'a str, revision: &'a str },
}
impl Source<'_> {
    fn read(&self, path:&Path)->Result<(PathBuf,String)> {
        match self {
            Self::Desktop(files)=>files.include_text(path),
            Self::Bundle{files,..}=>{
                let name=path.to_string_lossy().replace('\\',"/");
                let bytes=files.get(&name).ok_or_else(||invalid("Bundle Include file is missing"))?;
                if bytes.len()>super::MAX_BYTES { return Err(invalid("Bundle configuration exceeds 64 KiB")); }
                Ok((path.to_path_buf(),String::from_utf8(bytes.clone()).map_err(|_|invalid("Bundle configuration must be UTF-8"))?))
            }
        }
    }
    fn label(&self,path:&Path)->String {
        let path=path.to_string_lossy().replace('\\',"/");
        match self { Self::Desktop(_)=>path,Self::Bundle{prefix,..}=>format!("{prefix}/{path}") }
    }
    fn own_revision(&self,name:&str)->Option<String> {
        match self {Self::Bundle{owner,revision,..} if *owner==name=>Some((*revision).into()),_=>None}
    }
}

struct Expansion<'a> {
    source: Source<'a>,
    stack: HashSet<PathBuf>, packages: HashSet<String>,
    hashes: Vec<Value>, count: usize, bytes: usize, rows: usize,
}
impl Expansion<'_> {
    fn file(&mut self, profile: &mut Profile, reference: &IncludeRef, parent: &str, base: &Path, depth: usize, disabled: bool) -> Result<()> {
        let entry_id = format!("{parent}:{}", reference.id);
        let path = relative(base, &reference.path).map_err(|error| invalid(format!("{entry_id}: {}", error.message)))?;
        let source = self.source.label(&path);
        let result = (|| {
            if !id(&reference.id) || depth > 8 || self.count >= 64 { return Err(invalid("Invalid Include id or nesting/file limit exceeded")); }
            let (canonical, text) = self.source.read(&path)?;
            if !self.stack.insert(canonical.clone()) { return Err(invalid("Include cycle detected")); }
            self.count += 1; self.bytes += text.len();
            if self.bytes > 512 * 1024 { return Err(invalid("Include tree exceeds 512 KiB")); }
            profile.includes.push(IncludeBranch { entry_id: entry_id.clone(), source: source.clone() });
            let mut rows = rows(&path, &text)?;
            self.hashes.push(serde_json::json!({"source":source,"hash":format!("{:x}",Sha256::digest(text.as_bytes())),"bytes":text.len(),"rows":rows.len()}));
            self.rows += rows.len(); if self.rows > 512 { return Err(invalid("Include tree exceeds 512 entries")); }
            let mut ids = HashSet::new();
            for row in &rows {
                if !id(&row.id) || !ids.insert(&row.id) { return Err(invalid(format!("Invalid or duplicate local entry id: {}", row.id))); }
                if row.config.as_ref().is_some_and(|value| !value.is_object() || !super::config(value, 0)) { return Err(invalid(format!("Invalid config for {}",row.id))); }
            }
            let mut patched = HashSet::new();
            for patch in &reference.patches {
                if !patched.insert(&patch.id) { return Err(invalid("Duplicate local patch")); }
                let row = rows.iter_mut().find(|row| row.id == patch.id).ok_or_else(|| invalid(format!("Local patch target not found: {}",patch.id)))?;
                if let Some(disabled) = patch.disabled { row.disabled = disabled; }
                if let Some(config) = &patch.config {
                    if !config.is_object() || !super::config(config,0) { return Err(invalid("Invalid local patch config")); }
                    row.config = Some(config.clone());
                }
            }
            for mut row in rows {
                if row.name == super::super::runtime_log::FORMER_SERVICE {
                    row.name = super::super::runtime_log::SERVICE.into();
                }
                if super::super::retired_reporting_builtin(&row.name) { continue; }
                let child_id = format!("{entry_id}:{}",row.id);
                let disabled = disabled || reference.disabled || row.disabled;
                if row.name == "cordis:include" {
                    if row.revision.is_some() { return Err(invalid("Include cannot specify a package revision")); }
                    let options: Options = serde_json::from_value(row.config.ok_or_else(||invalid("Include requires path config"))?).map_err(|_|invalid("Invalid Include config"))?;
                    self.file(profile, &IncludeRef { id:row.id,path:options.path,patches:options.patches,disabled }, &entry_id, path.parent().unwrap_or(Path::new("")), depth+1, disabled)?;
                    continue;
                }
                if !self.packages.insert(row.name.clone()) { return Err(invalid(format!("Singleton plugin configured more than once: {}",row.name))); }
                if profile.document.patches.iter().any(|patch|patch.id==row.name) || profile.document.hosts.iter().any(|patch|patch.id==row.name) || profile.document.nodes.iter().any(|node|node.id==row.name) {
                    return Err(invalid(format!("Root override cannot target nested plugin {}",row.name)));
                }
                let entry: Option<&mut Entry> = profile.entries.iter_mut().chain(profile.host_entries.iter_mut()).find(|entry|entry.id==row.name);
                if let Some(entry) = entry {
                    if row.revision.is_some() { return Err(invalid("Compiled plugin revision is host-owned")); }
                    if disabled && !entry.optional { return Err(invalid(format!("Required plugin cannot be disabled: {}",row.name))); }
                    if profile.host_entries.iter().any(|entry|entry.id==row.name) && row.config.is_some() { return Err(invalid("Rust entry does not accept arbitrary config")); }
                    // Reborrow after checking the host catalog.
                    let entry = profile.entries.iter_mut().chain(profile.host_entries.iter_mut()).find(|entry|entry.id==row.name).unwrap();
                    entry.disabled=disabled; entry.config=row.config;
                } else {
                    if row.name.starts_with("mono.") || row.config.is_some() { return Err(invalid(format!("Unknown or unsupported plugin: {}",row.name))); }
                    profile.nodes.push(NodeEntry{id:row.name.clone(),revision:row.revision.or_else(||self.source.own_revision(&row.name)).ok_or_else(||invalid("Node entry requires a pinned revision"))?,disabled});
                }
                profile.placements.push(Placement{package_id:row.name,entry_id:child_id,source:source.clone()});
            }
            self.stack.remove(&canonical);
            Ok(())
        })();
        result.map_err(|error|invalid(format!("{entry_id} ({source}): {}",error.message)))
    }
}
pub(super) fn expand(mut profile: Profile, files: &ProfileFiles) -> Result<Profile> {
    let mut state = Expansion{source:Source::Desktop(files),stack:HashSet::new(),packages:HashSet::new(),hashes:Vec::new(),count:0,bytes:0,rows:0};
    let mut ids=HashSet::new();
    for reference in profile.document.includes.clone() {
        if ["host", "node", "installed"].contains(&reference.id.as_str()) { return Err(invalid("Root Include id is reserved for a host runtime")); }
        if !ids.insert(reference.id.clone()) { return Err(invalid("Duplicate root Include id")); }
        state.file(&mut profile,&reference,"include",Path::new(""),1,false)?;
    }
    validate_paths(&profile)?;
    profile.snapshot = serde_json::json!({"document":profile.document,"files":state.hashes});
    Ok(profile)
}

fn validate_paths(profile:&Profile)->Result<()> {
    super::validate_nodes(&profile.nodes)?;
    let mut paths:HashSet<_> = profile.includes.iter().map(|entry|entry.entry_id.clone()).collect();
    for entry in &profile.placements { if !paths.insert(entry.entry_id.clone()) { return Err(invalid("Duplicate configuration tree identity")); } }
    for entry in &profile.entries {
        if !profile.placements.iter().any(|placed|placed.package_id==entry.id) && !paths.insert(format!("include:{}",entry.id)) { return Err(invalid("Include id conflicts with a root plugin")); }
    }
    Ok(())
}

pub(super) fn append_bundle(profile:&mut Profile, files:&BTreeMap<String,Vec<u8>>, id:&str, owner:&str, revision:&str, patches:Vec<Patch>)->Result<()> {
    if !super::include::id(id) {return Err(invalid("Invalid bundle entry id"));}
    let prefix=format!("bundle:{owner}@{revision}");
    let hashes=profile.snapshot["files"].as_array().cloned().unwrap_or_default();
    let mut state=Expansion{source:Source::Bundle{files,prefix:&prefix,owner,revision},stack:HashSet::new(),
        packages:profile.placements.iter().map(|entry|entry.package_id.clone()).collect(),
        count:hashes.len(),bytes:hashes.iter().filter_map(|value|value["bytes"].as_u64()).sum::<u64>() as usize,
        rows:hashes.iter().filter_map(|value|value["rows"].as_u64()).sum::<u64>() as usize,hashes};
    state.file(profile,&IncludeRef{id:id.into(),path:"bundle.json".into(),disabled:false,patches},"include:bundles",Path::new(""),2,false)?;
    validate_paths(profile)?;
    profile.snapshot["files"]=Value::Array(state.hashes);
    Ok(())
}


