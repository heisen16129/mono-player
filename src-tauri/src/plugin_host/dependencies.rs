use crate::models::plugin_host::{ErrorCode, HostError, Manifest, Result, ServiceExport};
use std::collections::{BTreeMap, BTreeSet};

// Deterministic ordering applies only to required dependencies. Optional
// services must not become Cordis inject requirements or prevent activation.
pub(crate) fn resolve(manifests: &[Manifest], core: &[ServiceExport]) -> Result<Vec<String>> {
    let mut providers = BTreeMap::new();
    for service in core {
        if providers
            .insert(service.service_id.clone(), (None, service.version.clone()))
            .is_some()
        {
            return Err(HostError::new(
                ErrorCode::Conflict,
                "Duplicate core service",
            ));
        }
    }
    let mut dependencies = BTreeMap::<String, BTreeSet<String>>::new();
    for manifest in manifests {
        for module in &manifest.modules {
            let key = format!("{}/{}", manifest.id, module.id);
            if dependencies.insert(key.clone(), BTreeSet::new()).is_some() {
                return Err(HostError::new(
                    ErrorCode::Conflict,
                    "Duplicate module identity",
                ));
            }
            for service in &module.provides {
                if providers
                    .insert(
                        service.service_id.clone(),
                        (Some(key.clone()), service.version.clone()),
                    )
                    .is_some()
                {
                    return Err(HostError::new(
                        ErrorCode::Conflict,
                        "Duplicate service provider",
                    ));
                }
            }
        }
    }
    for manifest in manifests {
        for module in &manifest.modules {
            let key = format!("{}/{}", manifest.id, module.id);
            for requirement in &module.requires {
                if requirement.optional {
                    continue;
                }
                let (provider, version) =
                    providers.get(&requirement.service_id).ok_or_else(|| {
                        HostError::new(
                            ErrorCode::ServiceUnavailable,
                            format!("Missing service: {}", requirement.service_id),
                        )
                    })?;
                let range = semver::VersionReq::parse(&requirement.version)
                    .map_err(|_| HostError::invalid("Invalid service version requirement"))?;
                let version = semver::Version::parse(version)
                    .map_err(|_| HostError::invalid("Invalid provider version"))?;
                if !range.matches(&version) {
                    return Err(HostError::new(
                        ErrorCode::Unsupported,
                        format!("Incompatible service: {}", requirement.service_id),
                    ));
                }
                if let Some(provider) = provider {
                    dependencies.get_mut(&key).unwrap().insert(provider.clone());
                }
            }
        }
    }
    let mut order = Vec::new();
    while !dependencies.is_empty() {
        let ready = dependencies
            .iter()
            .find(|(_, required)| required.is_empty())
            .map(|(key, _)| key.clone())
            .ok_or_else(|| {
                HostError::new(
                    ErrorCode::Conflict,
                    format!(
                        "Circular service dependency: {}",
                        dependencies.keys().cloned().collect::<Vec<_>>().join(", ")
                    ),
                )
            })?;
        dependencies.remove(&ready);
        for required in dependencies.values_mut() {
            required.remove(&ready);
        }
        order.push(ready);
    }
    Ok(order)
}


