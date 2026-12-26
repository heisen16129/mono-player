//! One compiled Rust provider assembly for process startup and later Client profiles.
//! Profiles select provider IDs; no caller defines its own service implementation.
use super::{Entry, Profile};
use crate::{models::plugin_host::{ErrorCode, HostError, Manifest, Result, RuntimeState}, plugin_host::{self as host, commands::HostState, lifecycle::Lifecycle, remote::registry::Registry}};
use sha2::{Digest, Sha256};


const SOURCES: &[&[u8]] = &[
    include_bytes!("../web/startup/package.json"),
    include_bytes!("../http_server/package.json"),
    include_bytes!("../web/connection/package.json"),
    include_bytes!("../web/runtime/package.json"),
    #[cfg(any(windows,target_os="linux",target_os="macos"))]
    include_bytes!("../subprocess/package.json"),
    include_bytes!("../audio_output_service/package.json"),
    include_bytes!("../audio_transcode_service/package.json"),
    include_bytes!("../audio_effects_service/package.json"),
    include_bytes!("../audio_effects_host/package.json"),
    include_bytes!("../plugin_manager_service/package.json"),
    include_bytes!("../plugin_actions/package.json"),
    include_bytes!("../ui_language_service/package.json"),
    include_bytes!("../runtime_log/package.json"),

    include_bytes!("../gateway_runtime/package.json"),
    include_bytes!("../js_runtime/package.json"),
    include_bytes!("../ui_theme_service/package.json"),
    include_bytes!("../history_remote/package.json"),
    include_bytes!("../wallpaper_remote/package.json"),
    include_bytes!("../library_remote/package.json"),
    include_bytes!("../favorite_host_service/package.json"),
    include_bytes!("../playlist_host_service/package.json"),
    include_bytes!("../playback_remote/package.json"),
    include_bytes!("../playback_queue_service/package.json"),
    include_bytes!("../desktop_remote/package.json"),
    include_bytes!("../wallpaper_backend/package.json"),
    include_bytes!("../settings_remote/package.json"),
    include_bytes!("../downloads_remote/package.json"),
    include_bytes!("../sleep_timer_remote/package.json"),
    include_bytes!("../sources_remote/package.json"),
    include_bytes!("../local_lyrics_remote/package.json"),
    include_bytes!("../track_info_remote/package.json"),
    include_bytes!("../file_operations/package.json"),
    include_bytes!("../storage_files/package.json"),
    include_bytes!("../artwork/package.json"),
    include_bytes!("../background_media/package.json"),
 ];
pub fn catalog() -> Result<Vec<(Manifest, String)>> {
    SOURCES.iter().map(|source| Ok((host::manifest::parse(source, host::manifest::Trust::Builtin, env!("CARGO_PKG_VERSION"))?, format!("{:x}", Sha256::digest(source))))).collect()
}
pub fn entries(web_profile: bool) -> Result<Vec<Entry>> {
    Ok(catalog()?.into_iter().map(|(manifest, _)| {
        let web_component = host::web::is_component(&manifest.id);
        Entry {
            optional: matches!(manifest.id.as_str(), "mono.track-info-host-service" | host::runtime_log::SERVICE)
                || (web_component && !web_profile),
            name: manifest.id.clone(),
            disabled: web_component && !web_profile && std::env::var("MONO_WEB_ENABLED").as_deref() != Ok("1"),
            id: manifest.id,
            config: None,
        }
    }).collect())
}
pub fn retire_disabled(life: &mut Lifecycle, profile: &Profile) -> Result<()> {
    for entry in profile.host_entries.iter().filter(|entry| entry.disabled && !host::web::is_component(&entry.id)) {
        if let Some(instance) = life.snapshot().into_iter().find(|instance| instance.plugin_id == entry.id) {
            life.request_stop(&entry.id, &instance.instance_id)?;
            life.stopped(&entry.id, &instance.instance_id)?;
        }
    }
    Ok(())
}
/// Return true only when this request actually invokes a compiled provider's mount.
pub(crate) fn ensure(
    app: &crate::context::HostContext,
    state: &HostState,
    db: &impl host::repository::Catalog,
    life: &mut Lifecycle,
    registry: &mut Registry,
    id: &str,
) -> Result<bool> {
    if life.snapshot().iter().any(|instance| instance.plugin_id == id && instance.host_owned && instance.state == RuntimeState::Running) {
        return Ok(false);
    }
    if host::web::is_component(id) {
        host::web::ensure_component(app, life, id)?;
        return Ok(false);
    }
    match id {
        #[cfg(any(windows,target_os="linux",target_os="macos"))]
        "mono.subprocess" => {host::subprocess::remote::mount(db,life,registry,state.subprocess.clone(),std::sync::Arc::downgrade(&state.remote_services))?;},
        "mono.audio-effects-host-service" => {host::audio_effects_host::mount(app,db,life,registry)?;},
        "mono.audio-effects-control-host-service" => {host::audio_effects_service::mount(app,db,life,registry)?;},
        "mono.audio-output-host-service" => {host::audio_output_service::mount(app,db,life,registry)?;},
        host::audio_transcode_service::SERVICE => {host::audio_transcode_service::mount(&state.core,db,life,registry)?;},
        // UI reloads retain package background processes and their card-action subscriptions.
        "mono.plugin-manager-host-service" => {host::plugin_manager_service::ensure(app,db,life,registry)?;},
        host::plugin_actions::SERVICE => { host::plugin_actions::ensure(&state.core, db, life, registry)?; },
        "mono.ui-language-host-service" => {host::ui_language_service::ensure(app,db,life,registry)?;},
        host::runtime_log::SERVICE => {host::runtime_log::mount(crate::paths::data(app.paths()).map_err(|_|HostError::invalid("Data directory unavailable"))?.join("logs"),&state.lifecycle,&state.remote_services,db,life,registry)?;},
        "mono.ui-theme-host-service" => {host::ui_theme_service::ensure(app,db,life,registry)?;},
        "mono.search-history-host-service" => {host::history_remote::ensure(app,db,life,registry)?;},
        "mono.wallpaper-engine-host-service" => {host::wallpaper_remote::ensure(app,db,life,registry)?;},

        "mono.gateway-host-service" => { host::gateway_runtime::ensure(db, life)?; },
        host::http_server::SERVICE => {host::http_server::ensure(&state.core,db,life,registry)?;},
        "mono.js-runtime" => { host::js_runtime::lifecycle::ensure(db, life)?; },
        host::favorite_host_service::SERVICE => { host::favorite_host_service::mount(app, db, life, registry)?; },
        host::playlist_host_service::SERVICE => { host::playlist_host_service::mount(app, db, life, registry)?; },
        "mono.library-host-service" => {
            let backend = state.library_remote_backend.ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "Compiled backend is unavailable"))?;
            host::library_remote::mount(db, life, registry, host::library_remote::implementations(app, backend))?;
        },
        "mono.settings-host-service" => {host::settings_remote::ensure(app,db,life,registry)?;},
        "mono.wallpaper-host-service" => { host::wallpaper_backend::mount(app,db,life,registry)?; },
        "mono.desktop-lyrics-host-service" => {
            let backend=state.desktop_remote_backend.ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Desktop backend unavailable"))?;
            host::desktop_remote::ensure(db,life,registry,host::desktop_remote::implementations(app,backend))?;
        },
        host::playback_queue_service::SERVICE => { host::playback_queue_service::mount(app, db, life, registry)?; },
        "mono.playback-host-service" => {
            let backend = state.playback_remote_backend.ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "Compiled backend is unavailable"))?;
            host::playback_remote::mount(app, db, life, registry, host::playback_remote::implementations(app, backend))?;
        },
        "mono.download-host-service" => {
            let backend = state.downloads_remote_backend.ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "Compiled backend is unavailable"))?;
            host::downloads_remote::mount(db, life, registry, host::downloads_remote::implementations(app, backend))?;
        },
        "mono.sleep-timer-host-service" => {
            let backend = state.sleep_timer_remote_backend.ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "Compiled backend is unavailable"))?;
            host::sleep_timer_remote::mount(db, life, registry, host::sleep_timer_remote::implementations(app, backend))?;
        },
        "mono.music-source-host-service" => {
            let backend = state.sources_remote_backend.ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "Compiled backend is unavailable"))?;
            host::sources_remote::mount(db, life, registry, host::sources_remote::implementations(app, backend))?;
        },
        "mono.local-lyrics-host-service" => {
            let backend = state.local_lyrics_remote_backend.ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "Compiled backend is unavailable"))?;
            host::local_lyrics_remote::mount(db, life, registry, host::local_lyrics_remote::implementations(app, backend))?;
        },
        "mono.track-info-host-service" => {
            let backend = state.track_info_remote_backend.ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "Compiled backend is unavailable"))?;
            host::track_info_remote::mount(db, life, registry, host::track_info_remote::implementations(app, backend))?;
        },
        "mono.file-operations-host-service" => { host::file_operations::mount(db, life, registry, host::file_operations::implementations(app))?; },
        "mono.file-storage-host-service" => {
            let root = crate::paths::data(app.paths()).map_err(|_| HostError::new(ErrorCode::Internal, "Application storage directory unavailable"))?.join("storage-files");
            let files = host::file_operations::managed_directory(root, life, registry)?;
            host::storage_files::mount(app, db, life, registry, files)?;
        },
        "mono.artwork-host-service" => { host::artwork::mount(db, life, registry, host::artwork::implementations(app))?; },
        "mono.background-media-host-service" => { host::background_media::mount(db, life, registry, host::background_media::implementations(app))?; },
        "mono.interface-switch-host-service" => {host::interface_switch_service::ensure(app,db,life,registry)?;},
        _ => return Err(HostError::invalid("Unknown compiled host entry")),
    }
    Ok(true)
}

/// Existing Client profile policy is unchanged. Only provider construction is shared.
pub fn mount_for_profile(
    app: &crate::context::HostContext, state: &HostState, db: &impl host::repository::Catalog,
    life: &mut Lifecycle, registry: &mut Registry, profile: &Profile,
) -> Result<()> {
    retire_disabled(life, profile)?;
    if profile.host_entries.iter().any(|entry| entry.id == host::runtime_log::SERVICE && entry.disabled) {
        host::runtime_log::discard_startup();
    }
    for entry in &profile.host_entries {
        if entry.disabled { continue; }
        let id = entry.id.as_str();
        if id == "mono.file-storage-host-service" && registry.rust_provider_binding(
            "mono.file-operations-host-service", "mono.file-operations-host-service").is_none() {
            // The Client profile may leave this optional backend unavailable.
            // Process startup still requires the selected file-storage provider.
            host::reporting::bootstrap(app, db, life, registry);
            continue;
        }
        match ensure(app, state, db, life, registry, id) {
            Ok(true) if id == "mono.file-storage-host-service" => host::reporting::bootstrap(app, db, life, registry),
            Ok(_) => (),
            // Keep the same optional Client-side services; a selected native
            // provider still has one implementation and one lifecycle.
            Err(error) if error.code == ErrorCode::PluginDisabled && matches!(id,
                "mono.track-info-host-service" | host::runtime_log::SERVICE |
                "mono.file-operations-host-service" | "mono.file-storage-host-service" |
                "mono.artwork-host-service" | "mono.background-media-host-service") => (),
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

/// Subprocess must be available before the audio/download/scan workers start.
/// It is mounted by the same provider dispatcher as the normal profile phase.
pub(crate) fn before_workers(app: &crate::context::HostContext) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let state = app.state::<HostState>();
    let db = state.domains.as_ref().ok_or("Plugin catalog could not be opened")?;
    let mut life = state.lifecycle.lock().map_err(|_| "Plugin lifecycle is unavailable")?;
    let mut registry = state.remote_services.lock().map_err(|_| "Service registry is unavailable")?;
    ensure(app, &state, db, &mut life, &mut registry, "mono.subprocess")?;
    Ok(())
}

/// Headless startup selects the native profile; it does not construct providers differently.
#[cfg(windows)]
pub(crate) fn activate_initial(app: &crate::context::HostContext, profile: &str) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let source = super::cli_profiles().iter().find(|(name, _)| *name == profile)
        .ok_or("Unknown CLI profile")?.1;
    #[derive(serde::Deserialize)]
    struct InitialProfile { entries: Vec<InitialEntry> }
    #[derive(serde::Deserialize)]
    struct InitialEntry { id: String }
    let config: InitialProfile = serde_json::from_str(source)?;
    let state = app.state::<HostState>();
    let storage = state.domains.as_ref().ok_or("Plugin catalog could not be opened")?;
    let mut life = state.lifecycle.lock().map_err(|_| "Plugin lifecycle is unavailable")?;
    let mut registry = state.remote_services.lock().map_err(|_| "Service registry is unavailable")?;
    for entry in config.entries {
        match entry.id.as_str() {
            // The local transport starts after the selected providers are ready.
            "mono.ipc-server" => (),
            // This is an authenticated local caller identity, not a service provider.
            "mono.cli" => install_cli_identity(storage, &mut life)?,
            id => { ensure(app, &state, storage, &mut life, &mut registry, id)?; }
        }
    }
    Ok(())
}

#[cfg(windows)]
fn install_cli_identity(db: &impl host::repository::Catalog, life: &mut Lifecycle) -> Result<()> {
    let source = include_bytes!("../../../../mono-cli/package.json");
    let manifest = host::manifest::parse(source, host::manifest::Trust::Builtin, env!("CARGO_PKG_VERSION"))?;
    let revision = format!("{:x}", Sha256::digest(source));
    host::repository::install(db, &manifest, &revision, host::manifest::Trust::Builtin)?;
    host::repository::authorize(db, &manifest.id, &revision, &manifest.permissions)?;
    let instance = life.start_background(&manifest.id, &revision, manifest.permissions.into_iter().collect())?;
    life.ready(&manifest.id, &instance.instance_id)
}
