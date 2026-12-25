//! Validation shared by installation, desktop admission, and offline packaging.
use super::{manifest,package::VerifiedPackage};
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
        let module = package.manifest.modules.iter().find(|module| module.runtime == crate::models::plugin_host::Runtime::Client)
            .ok_or_else(|| HostError::invalid("UI build requires a Client module"))?;
        let mut names = vec![build.entry.clone()];
        if build.styles.len() > 1 || build.styles.iter().any(|path| !manifest::valid_path(path) || !path.ends_with(".css") || path == &build.entry) {
            return Err(HostError::invalid("Invalid UI styles"));
        }
        names.extend(build.styles.iter().cloned());
        names.sort();
        if build.format != "mono-ui-factory-v1" || build.entry != module.entry || !manifest::javascript_entry(&build.entry)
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
