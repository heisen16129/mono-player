//! Explicit, revision-pinned configuration contributions from verified installed archives.
use super::{invalid, IncludeBranch, Patch, Profile};
use crate::{models::plugin_host::{DesiredState, ErrorCode, HostError, Result}, plugin_host::{archive, node_runtime::background, dependencies, manifest::{self,Trust}}};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, path::Path};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
pub(crate) struct BundleRef {
    pub id: String,
    pub package_id: String,
    pub revision: String,
    #[serde(default)] pub disabled: bool,
    #[serde(default)] pub patches: Vec<Patch>,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct BundleMount {
    pub entry_id: String,
    pub package_id: String,
    pub revision: String,
    pub enabled: bool,
}

pub(super) fn expand(mut profile:Profile, storage:&super::packages::CatalogSnapshot, packages:Option<&Path>)->Result<Profile> {
    if profile.document.bundles.len()>8 {return Err(invalid("A profile supports at most 8 bundles"));}
    let mut ids=HashSet::new();let mut owners=HashSet::new();
    for reference in profile.document.bundles.clone() {
        let entry_id=format!("include:bundles:{}",reference.id);
        let result=(|| {
            if !super::include::id(&reference.id) || !manifest::valid_name(&reference.package_id)
                || reference.package_id.starts_with("mono.") || !ids.insert(reference.id.clone()) || !owners.insert(reference.package_id.clone())
                || reference.revision.len()!=64 || !reference.revision.bytes().all(|byte|byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)) {
                return Err(invalid("Invalid or duplicate bundle selection"));
            }
            profile.bundles.push(BundleMount{entry_id:entry_id.clone(),package_id:reference.package_id.clone(),revision:reference.revision.clone(),enabled:!reference.disabled});
            if reference.disabled {return Ok(());}
            let stored=storage.get(&reference.package_id)?.ok_or_else(||HostError::new(ErrorCode::NotFound,"Bundle package is not installed"))?;
            if stored.revision!=reference.revision {return Err(HostError::new(ErrorCode::Conflict,"Bundle package revision changed"));}
            if stored.trust!=Trust::TrustedExternal {return Err(HostError::new(ErrorCode::PermissionDenied,"Bundle requires host-established external trust"));}
            if stored.desired!=DesiredState::Enabled {return Err(HostError::new(ErrorCode::PluginDisabled,"Bundle package is disabled"));}
            if stored.data_version!=stored.manifest.data_version {return Err(HostError::new(ErrorCode::Conflict,"Bundle package data migration is required"));}
            let root=packages.ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin package directory is unavailable"))?;
            let package=archive::load_with_trust(root,&reference.package_id,&reference.revision,stored.trust)?;
            if package.manifest!=stored.manifest {return Err(invalid("Bundle manifest differs from its installed authorization"));}
            if !profile.includes.iter().any(|entry|entry.entry_id=="include:bundles") {
                profile.includes.push(IncludeBranch{entry_id:"include:bundles".into(),source:"installed-bundles".into()});
            } else if profile.includes.iter().find(|entry|entry.entry_id=="include:bundles").unwrap().source!="installed-bundles" {
                return Err(invalid("Bundle namespace conflicts with a file Include"));
            }
            super::include::append_bundle(&mut profile, &package.files, &reference.id, &reference.package_id, &reference.revision, reference.patches)?;
            Ok(())
        })();
        if let Err(error)=result {return Err(HostError::new(error.code,format!("{entry_id}: {}",error.message)));}
    }
    if profile.bundles.iter().any(|bundle|bundle.enabled) { order_nodes(&mut profile,storage)?; }
    profile.snapshot["bundles"]=serde_json::to_value(&profile.bundles).map_err(|_|invalid("Cannot serialize bundle preview"))?;
    Ok(profile)
}

fn order_nodes(profile:&mut Profile,storage:&super::packages::CatalogSnapshot)->Result<()> {
    let mut manifests=Vec::new();
    for node in profile.nodes.iter().filter(|node|!node.disabled) {
        let location=profile.placements.iter().find(|entry|entry.package_id==node.id).map(|entry|entry.entry_id.as_str()).unwrap_or(&node.id);
        manifests.push(background::validate_node_package(storage.get(&node.id)?.ok_or_else(||HostError::new(ErrorCode::NotFound,"Plugin package is not installed"))?,&node.revision).map_err(|error|HostError::new(error.code,format!("{location}: {}",error.message)))?.manifest);
    }
    let mut services=Vec::new();
    for (manifest,_) in super::native::catalog()? {
        if profile.host_entries.iter().any(|entry|entry.id==manifest.id && entry.disabled)
            || storage.get(&manifest.id)?.is_some_and(|package|package.desired==DesiredState::Disabled) {continue;}
        services.extend(manifest.modules.into_iter().flat_map(|module|module.provides));
    }
    let order=dependencies::resolve(&manifests,&services).map_err(|error|HostError::new(error.code,format!("Bundle service dependencies: {}",error.message)))?;
    profile.nodes.sort_by_key(|node|order.iter().position(|key|key.starts_with(&format!("{}/",node.id))).unwrap_or(usize::MAX));
    Ok(())
}


