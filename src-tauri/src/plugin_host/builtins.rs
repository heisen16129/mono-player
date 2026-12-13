use super::{
    dependencies,
    lifecycle::Lifecycle,
    manifest::{parse, Trust},
    repository,
};
use crate::models::plugin_host::{DesiredState, Manifest, Result, ServiceExport};
use serde::Serialize;
use sha2::{Digest, Sha256};

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum BuiltinScope {
    Startup,
    Application,
    Desktop,
    Tray,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Activation {
    pub manifest: Manifest,
    pub optional: bool,
    pub instance_id: String,
    pub package_revision: String,
    pub entry_id: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub include_paths: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub config: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hmr_profile: Option<serde_json::Value>,
}



pub(crate) fn activate_profile(
    lifecycle: &mut Lifecycle, storage: &impl crate::plugin_host::repository::Catalog, scope: BuiltinScope,
    profile: Option<&super::profile::Profile>,
) -> Result<Vec<Activation>> {
    activate_selected(lifecycle,storage,scope,profile,None,None)
}

pub(crate) fn activate_owner(lifecycle:&mut Lifecycle,storage:&impl crate::plugin_host::repository::Catalog,scope:BuiltinScope,profile:Option<&super::profile::Profile>,owner:&str)->Result<Vec<Activation>> {
    activate_selected(lifecycle,storage,scope,profile,None,Some(owner))
}

pub(crate) fn activate_subset(lifecycle:&mut Lifecycle,storage:&impl crate::plugin_host::repository::Catalog,profile:&super::profile::Profile,ids:&std::collections::HashSet<String>)->Result<Vec<Activation>> {
    activate_selected(lifecycle,storage,BuiltinScope::Application,Some(profile),Some(ids),None)
}
fn activate_selected(lifecycle:&mut Lifecycle,storage:&impl crate::plugin_host::repository::Catalog,scope:BuiltinScope,profile:Option<&super::profile::Profile>,ids:Option<&std::collections::HashSet<String>>,owner:Option<&str>)->Result<Vec<Activation>> {
    // Startup contributions are activated by the isolated page registry, not Cordis.
    // Keep accepting the legacy bootstrap scope without starting a second instance.
    if matches!(scope, BuiltinScope::Startup) { return Ok(Vec::new()); }
    if let Some(profile) = profile { validate_profile(storage, profile)?; }
    super::gateway_runtime::ensure(storage,lifecycle)?;
    let previous: std::collections::HashSet<_> = lifecycle
        .snapshot()
        .into_iter()
        .map(|instance| instance.instance_id)
        .collect();
    let result=storage.batch(|transaction|activate_in_transaction(lifecycle,transaction,scope,profile,ids,owner));
    if result.is_err() {
        // A partially authorized batch is never returned to JavaScript. Revoke
        // only this batch; an independently mounted startup page stays alive.
        for instance in lifecycle.snapshot() {
            if previous.contains(&instance.instance_id) {
                continue;
            }
            lifecycle.request_stop(&instance.plugin_id, &instance.instance_id)?;
            lifecycle.stopped(&instance.plugin_id, &instance.instance_id)?;
        }
    }
    result
}

fn sources(scope: BuiltinScope) -> &'static [&'static [u8]] {
    match scope {
        BuiltinScope::Startup => &[super::builtin_startup::MANIFEST],
        BuiltinScope::Tray => &[include_bytes!("../../../src/plugins/tray-menu/manifest.json")],
        BuiltinScope::Desktop => &[include_bytes!(
            "../../../src/plugins/desktop-lyrics/manifest.json"
        )],
        BuiltinScope::Application => include!("application_manifests.in"),
    }
}

// The same plugin also boots in an independent desktop window. Only its
// main-window settings contribution requires the application context.
fn scoped_manifest(source:&[u8],scope:BuiltinScope)->Result<Manifest>{
    let mut manifest=parse(source,Trust::Builtin,env!("CARGO_PKG_VERSION"))?;
    if matches!(scope,BuiltinScope::Application) && manifest.id=="mono.desktop-lyrics"{
        for requirement in &mut manifest.modules[0].requires{if requirement.service_id=="mono.application.context"{requirement.optional=false;}}
    }
    Ok(manifest)
}

pub(crate) fn catalog(scope: BuiltinScope) -> Result<Vec<Manifest>> {
    sources(scope).iter().map(|source| scoped_manifest(source,scope)).collect()
}

pub(crate) fn entry_catalog(scope: BuiltinScope) -> Result<Vec<(Manifest, String)>> {
    sources(scope).iter().map(|source| {
        let revision = if matches!(scope, BuiltinScope::Startup) {
            super::builtin_startup::revision()
        } else {
            format!("{:x}", Sha256::digest(source))
        };
        Ok((scoped_manifest(source, scope)?, revision))
    }).collect()
}

include!("builtin_core_services.in");

pub(crate) fn validate_profile(storage: &impl crate::plugin_host::repository::Catalog, profile: &super::profile::Profile) -> Result<()> {
    validate_profile_with(profile,|id|Ok(repository::get(storage,id)?.is_some_and(|package|package.desired==DesiredState::Disabled)))
}
pub(crate) fn validate_profile_snapshot(storage:&super::profile::packages::CatalogSnapshot,profile:&super::profile::Profile)->Result<()>{
    validate_profile_with(profile,|id|Ok(storage.get(id)?.is_some_and(|package|package.desired==DesiredState::Disabled)))
}
fn validate_profile_with(profile:&super::profile::Profile,disabled:impl Fn(&str)->Result<bool>)->Result<()>{
    let mut active = Vec::new();
    for manifest in catalog(BuiltinScope::Application)? {
        if !profile.entries.iter().any(|entry| entry.id == manifest.id && !entry.disabled) { continue; }
        if disabled(&manifest.id)? { continue; }
        active.push(manifest);
    }
    let disabled_services: Vec<_> = super::profile::native::catalog()?.into_iter()
        .filter(|(manifest, _)| profile.host_entries.iter().any(|entry| entry.id == manifest.id && entry.disabled))
        .flat_map(|(manifest, _)| manifest.modules.into_iter().flat_map(|module| module.provides)).collect();
    let services: Vec<_> = core_services().into_iter().filter(|service| !disabled_services.iter().any(|disabled| disabled.service_id == service.service_id)).collect();
    dependencies::resolve(&active, &services).map(|_| ())
}

fn activate_in_transaction(
    lifecycle: &mut Lifecycle,
    storage: &impl crate::plugin_host::repository::Catalog,
    scope: BuiltinScope,
    profile: Option<&super::profile::Profile>,
    ids: Option<&std::collections::HashSet<String>>,
    owner: Option<&str>,
) -> Result<Vec<Activation>> {
    let desktop_window = matches!(scope, BuiltinScope::Desktop);
    let sources = sources(scope);
    let manifests: Vec<Manifest> = sources
        .iter()
        .map(|source| scoped_manifest(source,scope))
        .collect::<Result<_>>()?;
    let enabled = manifests
        .iter()
        .map(|manifest| {
            Ok(!profile.is_some_and(|profile| !profile.entries.iter().any(|entry| entry.id == manifest.id && !entry.disabled)) && !repository::get(storage, &manifest.id)?
                .is_some_and(|package| package.desired == DesiredState::Disabled))
        })
        .collect::<Result<Vec<bool>>>()?;
    let active_manifests: Vec<_> = manifests
        .iter()
        .zip(&enabled)
        .filter(|(_, enabled)| **enabled)
        .map(|(manifest, _)| manifest.clone())
        .collect();
    for (manifest, enabled) in manifests.iter().zip(&enabled) {
        if ids.is_some_and(|ids|!ids.contains(&manifest.id)) {continue;}
        if !enabled {
            for instance in lifecycle.snapshot().into_iter().filter(|instance| instance.plugin_id==manifest.id && !instance.host_owned && instance.owner.as_deref()==owner && instance.desktop_window==desktop_window) {
                lifecycle.request_stop(&instance.plugin_id,&instance.instance_id)?;
                lifecycle.stopped(&instance.plugin_id, &instance.instance_id)?;
            }
        }
    }
    let order = dependencies::resolve(
        &active_manifests,
        &core_services(),
    )?;
    let mut candidates: Vec<_> = manifests.into_iter().zip(sources).collect();
    candidates.sort_by_key(|(manifest, _)| {
        order
            .iter()
            .position(|key| key.starts_with(&format!("{}/", manifest.id)))
            .unwrap_or(usize::MAX)
    });
    let mut activations = Vec::new();
    for (manifest, source) in candidates {
        if ids.is_some_and(|ids|!ids.contains(&manifest.id)) {continue;}
        let previous = repository::get(storage, &manifest.id)?;
        // A trusted main-window reload replaces its previous activation rather
        // than authorizing stale fibers to act on the replacement instance.
        for old in lifecycle.snapshot().into_iter().filter(|instance| instance.plugin_id==manifest.id && !instance.host_owned && instance.owner.as_deref()==owner && instance.desktop_window==desktop_window) {
            lifecycle.request_stop(&old.plugin_id,&old.instance_id)?;
            lifecycle.stopped(&old.plugin_id, &old.instance_id)?;
        }
        if profile.is_some_and(|profile| !profile.entries.iter().any(|entry| entry.id == manifest.id && !entry.disabled)) || previous
            .as_ref()
            .is_some_and(|package| package.desired == DesiredState::Disabled)
        {
            continue;
        }
        let revision = format!("{:x}", Sha256::digest(source));
        if !previous.is_some_and(|package| package.revision == revision) {
            repository::install(storage, &manifest, &revision, Trust::Builtin)?;
        }
        // Compiled builtins receive host-defined grants, not Manifest-defined trust.
        repository::authorize(storage, &manifest.id, &revision, &manifest.permissions)?;
        let package = repository::get(storage, &manifest.id)?.unwrap();
        let grants=package.grants.into_iter().collect();
        let instance = match owner {
            Some(owner)=>lifecycle.start_for_owner(&manifest.id,&revision,grants,owner,false,false)?,
            None if desktop_window=>lifecycle.start_desktop_window(&manifest.id,&revision,grants)?,
            None=>lifecycle.start(&manifest.id,&revision,grants)?,
        };
        let profile_entry = profile.and_then(|profile| profile.entries.iter().find(|entry| entry.id == manifest.id));
        let config = profile_entry.and_then(|entry| entry.config.clone());
        activations.push(Activation {
            optional: profile_entry.is_some_and(|entry| entry.optional),
            entry_id: profile.and_then(|profile|profile.placements.iter().find(|entry|entry.package_id==manifest.id)).map(|entry|entry.entry_id.clone()).unwrap_or_else(||format!("include:{}",manifest.id)),
            include_paths: if activations.is_empty() { profile.map(|profile|profile.includes.iter().map(|entry|entry.entry_id.clone()).collect()).unwrap_or_default() } else { Vec::new() },
            hmr_profile: if manifest.id == "mono.hmr" { profile.map(|profile| profile.snapshot.clone()) } else { None },
            manifest,
            config,
            instance_id: instance.instance_id,
            package_revision: instance.revision,
        });
    }
    Ok(activations)
}


