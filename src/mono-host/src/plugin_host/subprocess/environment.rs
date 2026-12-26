use super::spec::{invalid, EnvironmentMode, Result};
use std::collections::BTreeMap;

fn key(name: &str, windows: bool) -> String {
    if windows { name.to_uppercase() } else { name.to_owned() }
}
pub(super) fn normalize(env: &BTreeMap<String, Option<String>>, windows: bool) -> Result<BTreeMap<String, Option<String>>> {
    let mut result = BTreeMap::new();
    for (name, value) in env {
        if name.is_empty() || name.contains(['\0', '=']) || value.as_ref().is_some_and(|v|v.contains('\0')) {
            return Err(invalid("Invalid environment variable"));
        }
        if result.insert(key(name, windows), value.clone()).is_some() {
            return Err(invalid("Duplicate environment variable after case normalization"));
        }
    }
    Ok(result)
}

pub(super) fn merge(mode: &EnvironmentMode, overrides: &BTreeMap<String, Option<String>>, parent: impl IntoIterator<Item=(String, String)>, windows: bool) -> Result<BTreeMap<String, String>> {
    let overrides = normalize(overrides, windows)?;
    let mut result = BTreeMap::new();
    if *mode == EnvironmentMode::Inherit {
        for (name, value) in parent {
            let upper = name.to_uppercase();
            if ["KEY", "PASSWORD", "SECRET", "TOKEN"].iter().any(|v|upper.contains(v))
                || upper.starts_with("MONO_") || name.contains(['\0', '=']) || value.contains('\0') { continue; }
            result.insert(key(&name, windows), value);
        }
    }
    for (name, value) in overrides {
        if let Some(value) = value { result.insert(name, value); }
        else { result.remove(&name); }
    }
    Ok(result)
}
