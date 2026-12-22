//! Validation shared by installation, desktop admission, and offline packaging.
use super::package::VerifiedPackage;
use crate::models::plugin_host::{HostError, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

pub(crate) const EXECUTE: &str = "runtime.ui.execute";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Build {
    format: String,
    entry: String,
    styles: Vec<String>,
    shared_dependencies: BTreeMap<String, String>,
    pub(crate) files: BTreeMap<String, String>,
}



impl Build {
    pub(crate) fn inspect(package: &VerifiedPackage) -> Result<Self> {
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
