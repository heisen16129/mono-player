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
        BuiltinScope::Startup => &[include_bytes!(
            "../../../src/plugins/startup-ui/manifest.json"
        )],
        BuiltinScope::Tray => &[include_bytes!("../../../src/plugins/tray-menu/manifest.json")],
        BuiltinScope::Desktop => &[include_bytes!(
            "../../../src/plugins/desktop-lyrics/manifest.json"
        )],
        BuiltinScope::Application => &[
            include_bytes!("../../../src/plugins/connection/manifest.json"),
            include_bytes!("../../../src/plugins/hmr/manifest.json"),
            include_bytes!("../../../src/plugins/gateway-desktop/manifest.json"),
            include_bytes!("../../../src/plugins/remote-client/manifest.json"),
            include_bytes!("../../../src/plugins/timer/manifest.json"),
            include_bytes!("../../../src/plugins/storage/manifest.json"),
            include_bytes!("../../../src/plugins/storage-files/manifest.json"),
            include_bytes!("../../../src/plugins/file-operations-service/manifest.json"),
            include_bytes!("../../../src/plugins/event-reporting/manifest.json"),
            include_bytes!("../../../src/plugins/log-reporting/manifest.json"),
            include_bytes!("../../../src/plugins/storage-sqlite/manifest.json"),
            include_bytes!("../../../src/plugins/storage-json/manifest.json"),
            include_bytes!("../../../src/plugins/storage-memory/manifest.json"),
            include_bytes!("../../../src/plugins/storage-local/manifest.json"),
            include_bytes!("../../../src/plugins/storage-domain/manifest.json"),
            include_bytes!("../../../src/plugins/sleep-timer/manifest.json"),
            include_bytes!("../../../src/plugins/playback-queue/manifest.json"),
            include_bytes!("../../../src/plugins/sources/manifest.json"),
            include_bytes!("../../../src/plugins/download-service/manifest.json"),
            include_bytes!("../../../src/plugins/playback/manifest.json"),
            include_bytes!("../../../src/plugins/desktop-lyrics/manifest.json"),
            include_bytes!("../../../src/plugins/library/manifest.json"),
            include_bytes!("../../../src/plugins/playlist-service/manifest.json"),
            include_bytes!("../../../src/plugins/favorite-service/manifest.json"),
            include_bytes!("../../../src/plugins/local-lyrics-service/manifest.json"),
            include_bytes!("../../../src/plugins/track-info/manifest.json"),
            include_bytes!("../../../src/plugins/lyrics-search/manifest.json"),
            include_bytes!("../../../src/plugins/source-search-ui/manifest.json"),
            include_bytes!("../../../src/plugins/track-table/manifest.json"),
            include_bytes!("../../../src/plugins/default-cover/manifest.json"),
            include_bytes!("../../../src/plugins/track-cover/manifest.json"),
            include_bytes!("../../../src/plugins/spinner-icon/manifest.json"),
            include_bytes!("../../../src/plugins/empty-state/manifest.json"),
            include_bytes!("../../../src/plugins/base-context-menu/manifest.json"),
            include_bytes!("../../../src/plugins/base-dialog/manifest.json"),
            include_bytes!("../../../src/plugins/image-cropper/manifest.json"),
            include_bytes!("../../../src/plugins/search-input/manifest.json"),
            include_bytes!("../../../src/plugins/folder-cover/manifest.json"),
            include_bytes!("../../../src/plugins/discover-ui/online-search/manifest.json"),
            include_bytes!("../../../src/plugins/library-content-layout/manifest.json"),
            include_bytes!("../../../src/plugins/cover-search/manifest.json"),
            include_bytes!("../../../src/plugins/track-metadata/manifest.json"),
            include_bytes!("../../../src/plugins/cover-editor/manifest.json"),
            include_bytes!("../../../src/plugins/lyrics-renderers/manifest.json"),
            include_bytes!("../../../src/plugins/lyrics-parser/manifest.json"),
            include_bytes!("../../../src/plugins/ui-slots/manifest.json"),
            include_bytes!("../../../src/plugins/ui-layout/manifest.json"),
            include_bytes!("../../../src/plugins/theme-ui/manifest.json"),
            include_bytes!("../../../src/plugins/navigation/manifest.json"),
            include_bytes!("../../../src/plugins/navigation-brand/manifest.json"),
            include_bytes!("../../../src/plugins/navigation-menu/manifest.json"),
            include_bytes!("../../../src/plugins/favorites-ui/manifest.json"),
            include_bytes!("../../../src/plugins/playlists-ui/manifest.json"),
            include_bytes!("../../../src/plugins/account-bar/manifest.json"),
            include_bytes!("../../../src/plugins/window-controls-ui/manifest.json"),
            include_bytes!("../../../src/plugins/content/manifest.json"),
            include_bytes!("../../../src/plugins/playback-bar/manifest.json"),
            include_bytes!("../../../src/plugins/notifications/manifest.json"),
            include_bytes!("../../../src/plugins/ui-settings/manifest.json"),
            include_bytes!("../../../src/plugins/settings-general-ui/manifest.json"),
            include_bytes!("../../../src/plugins/ui-language/manifest.json"),
            include_bytes!("../../../src/plugins/settings-interface-ui/manifest.json"),
            include_bytes!("../../../src/plugins/settings-playback-ui/manifest.json"),
            include_bytes!("../../../src/plugins/audio-effects/manifest.json"),
            include_bytes!("../../../src/plugins/audio-effects-host/manifest.json"),
            include_bytes!("../../../src/plugins/playback-behavior/manifest.json"),
            include_bytes!("../../../src/plugins/settings-lyrics-ui/manifest.json"),
            include_bytes!("../../../src/plugins/settings-plugins-ui/manifest.json"),
            include_bytes!("../../../src/plugins/settings-system-ui/manifest.json"),
            include_bytes!("../../../src/plugins/lyrics-wallpaper/manifest.json"),
            include_bytes!("../../../src/plugins/shortcuts/manifest.json"),
            include_bytes!("../../../src/plugins/track-context-menu/manifest.json"),
            include_bytes!("../../../src/plugins/playlist-context-menu/manifest.json"),
            include_bytes!("../../../src/plugins/add-to-playlist-dialog/manifest.json"),
            include_bytes!("../../../src/plugins/playlist-dialog/manifest.json"),
            include_bytes!("../../../src/plugins/playlist-cover-crop/manifest.json"),
            include_bytes!("../../../src/plugins/scan-dialog/manifest.json"),
            include_bytes!("../../../src/plugins/playback-speed/manifest.json"),
            include_bytes!("../../../src/plugins/volume-control/manifest.json"),

            include_bytes!("../../../src/plugins/lyrics-page-ui/manifest.json"),
            include_bytes!("../../../src/plugins/library-home-ui/manifest.json"),
            include_bytes!("../../../src/plugins/local-folders/manifest.json"),
            include_bytes!("../../../src/plugins/all-songs-ui/manifest.json"),
            include_bytes!("../../../src/plugins/recent-added-ui/manifest.json"),
            include_bytes!("../../../src/plugins/recent-played-ui/manifest.json"),
            include_bytes!("../../../src/plugins/library-panel/manifest.json"),
            include_bytes!("../../../src/plugins/discover-ui/manifest.json"),
            include_bytes!("../../../src/plugins/workspace-view/manifest.json"),
            include_bytes!("../../../src/plugins/albums-ui/manifest.json"),
            include_bytes!("../../../src/plugins/artists-ui/manifest.json"),
            include_bytes!("../../../src/plugins/artist-panel/manifest.json"),
            include_bytes!("../../../src/plugins/downloads-ui/manifest.json"),
            include_bytes!("../../../src/plugins/plugin-manager-ui/manifest.json"),
        ],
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
    sources(scope).iter().map(|source| Ok((scoped_manifest(source,scope)?, format!("{:x}", Sha256::digest(source))))).collect()
}

pub(crate) fn core_services() -> Vec<ServiceExport> {
    let mut services=vec![ServiceExport{service_id:"mono.wallpaper-access".into(),version:"1.0.0".into()},ServiceExport{service_id:"mono.audio-effects-host-service".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.audio-effects-service".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.playback-behavior-service".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.artwork-service".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.audio-output-service".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.plugin-manager-service".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.ui-language-service".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.ui-theme-service".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.search-history-access".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.wallpaper-engine-access".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.desktop-card".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.settings".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.track-info-access".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.desktop-access".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.local-lyrics-access".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.music-source-service".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.sleep-timer-control".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.download-tasks".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.playback-control".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.library-data".into(),version:"1.0.0".into()},ServiceExport {service_id:"mono.gateway-runtime".into(),version:"1.0.0".into()},ServiceExport {
            service_id: "mono.startup-state".into(),
            version: "1.0.0".into(),
        }];
    #[cfg(any(windows,target_os="linux",target_os="macos"))]
    services.push(ServiceExport {service_id:"mono.subprocess".into(),version:"1.0.0".into()});
    services
}

pub(crate) fn validate_profile(storage: &impl crate::plugin_host::repository::Catalog, profile: &super::profile::Profile) -> Result<()> {
    validate_profile_with(profile,|id|Ok(repository::get(storage,id)?.is_some_and(|package|package.desired==DesiredState::Disabled)))
}
pub(crate) fn validate_profile_snapshot(storage:&super::profile::packages::CatalogSnapshot,profile:&super::profile::Profile)->Result<()>{
    validate_profile_with(profile,|id|Ok(storage.get(id)?.is_some_and(|package|package.desired==DesiredState::Disabled)))
}
fn validate_profile_with(profile:&super::profile::Profile,disabled:impl Fn(&str)->Result<bool>)->Result<()>{
    let mut active = Vec::new();
    for manifest in catalog(BuiltinScope::Application)? {
        if profile.entry(&manifest.id).disabled { continue; }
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
    let sources = sources(scope);
    let manifests: Vec<Manifest> = sources
        .iter()
        .map(|source| scoped_manifest(source,scope))
        .collect::<Result<_>>()?;
    let enabled = manifests
        .iter()
        .map(|manifest| {
            Ok(!profile.is_some_and(|profile| profile.entry(&manifest.id).disabled) && !repository::get(storage, &manifest.id)?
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
            for instance in lifecycle.snapshot().into_iter().filter(|instance| instance.plugin_id==manifest.id && !instance.host_owned && instance.owner.as_deref()==owner) {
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
        for old in lifecycle.snapshot().into_iter().filter(|instance| instance.plugin_id==manifest.id && !instance.host_owned && instance.owner.as_deref()==owner) {
            lifecycle.request_stop(&old.plugin_id,&old.instance_id)?;
            lifecycle.stopped(&old.plugin_id, &old.instance_id)?;
        }
        if profile.is_some_and(|profile| profile.entry(&manifest.id).disabled) || previous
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
            None=>lifecycle.start(&manifest.id,&revision,grants)?,
        };
        let config = profile.and_then(|profile| profile.entry(&manifest.id).config.clone());
        activations.push(Activation {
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


