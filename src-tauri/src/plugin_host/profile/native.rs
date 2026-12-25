//! Compiled Rust providers are selected by profile entries, never by code paths.
use super::{Entry, Profile};
use crate::{models::plugin_host::{ErrorCode, HostError, Manifest, Result}, plugin_host::{self as host, commands::HostState, lifecycle::Lifecycle, remote::registry::Registry}};
use sha2::{Digest, Sha256};
use tauri::Manager;

const SOURCES: &[&[u8]] = &[
    include_bytes!("../web/startup/package.json"),
    include_bytes!("../web/server/package.json"),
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
    include_bytes!("../shortcut_host/package.json"),
    include_bytes!("../window_host/package.json"),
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
pub(crate) fn catalog() -> Result<Vec<(Manifest, String)>> {
    SOURCES.iter().map(|source| Ok((host::manifest::parse(source, host::manifest::Trust::Builtin, env!("CARGO_PKG_VERSION"))?, format!("{:x}", Sha256::digest(source))))).collect()
}
pub(crate) fn entries(web_profile: bool) -> Result<Vec<Entry>> {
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
fn optional(result: Result<host::gateway::Binding>) -> Result<()> {
    match result { Err(error) if error.code == ErrorCode::PluginDisabled => Ok(()), result => result.map(|_| ()) }
}
pub(crate) fn retire_disabled(life: &mut Lifecycle, profile: &Profile) -> Result<()> {
    for entry in profile.host_entries.iter().filter(|entry| entry.disabled && !host::web::is_component(&entry.id)) {
        if let Some(instance) = life.snapshot().into_iter().find(|instance| instance.plugin_id == entry.id) {
            life.request_stop(&entry.id, &instance.instance_id)?;
            life.stopped(&entry.id, &instance.instance_id)?;
        }
    }
    Ok(())
}
pub(crate) fn mount_for_carrier(app:&tauri::AppHandle,state:&HostState,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,profile:&Profile,preserve:bool)->Result<()> {
    retire_disabled(life, profile)?;
    if profile.host_entries.iter().any(|entry| entry.id == host::runtime_log::SERVICE && entry.disabled) {
        host::runtime_log::discard_startup();
    }
    for entry in &profile.host_entries {
        if entry.disabled { continue; }
        if preserve && life.snapshot().iter().any(|instance|instance.plugin_id==entry.id && instance.host_owned && instance.state==crate::models::plugin_host::RuntimeState::Running) {continue;}
        if host::web::is_component(&entry.id) {host::web::ensure_component(app,life,&entry.id)?;continue;}
        match entry.id.as_str() {
            #[cfg(any(windows,target_os="linux",target_os="macos"))]
            "mono.subprocess" => {host::subprocess::remote::mount(db,life,registry,state.subprocess.clone(),std::sync::Arc::downgrade(&state.remote_services))?;},
            "mono.audio-effects-host-service" => {host::audio_effects_host::mount(app,db,life,registry)?;},
            "mono.audio-effects-control-host-service" => {host::audio_effects_service::mount(app,db,life,registry)?;},
            "mono.audio-output-host-service" => {host::audio_output_service::mount(app,db,life,registry)?;},
            host::audio_transcode_service::SERVICE => {host::audio_transcode_service::mount(app,db,life,registry)?;},
            // UI reloads retain package background processes and their card-action subscriptions.
            "mono.plugin-manager-host-service" => {host::plugin_manager_service::ensure(app,db,life,registry)?;},
            host::window_host::SERVICE => { host::window_host::mount(app, db, life, registry)?; },
            host::shortcut_host::SERVICE => { host::shortcut_host::mount(app, db, life, registry)?; },
            host::plugin_actions::SERVICE => { host::plugin_actions::ensure(app, db, life, registry)?; },
            "mono.ui-language-host-service" => {host::ui_language_service::mount(app,db,life,registry)?;},
            host::runtime_log::SERVICE => {optional(host::runtime_log::mount(app,state,db,life,registry))?;},
            "mono.ui-theme-host-service" => {host::ui_theme_service::mount(app,db,life,registry)?;},
            "mono.search-history-host-service" => {host::history_remote::mount(app,db,life,registry)?;},
            "mono.wallpaper-engine-host-service" => {host::wallpaper_remote::mount(app,db,life,registry)?;},

            "mono.gateway-host-service" => { host::gateway_runtime::ensure(db, life)?; },
            "mono.js-runtime" => { host::js_runtime::lifecycle::ensure(db, life)?; },
            host::favorite_host_service::SERVICE => { host::favorite_host_service::mount(app, db, life, registry)?; },
            host::playlist_host_service::SERVICE => { host::playlist_host_service::mount(app, db, life, registry)?; },
            "mono.library-host-service" => {
                let backend = state.library_remote_backend.ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "Compiled backend is unavailable"))?;
                host::library_remote::mount(db, life, registry, host::library_remote::implementations(app, backend))?;
            },
            "mono.settings-host-service" => {host::settings_remote::mount(app,db,life,registry)?;},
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
                optional(host::track_info_remote::mount(db, life, registry, host::track_info_remote::implementations(app, backend)))?;
            },
            "mono.file-operations-host-service" => { optional(host::file_operations::mount(db, life, registry, host::file_operations::implementations(app)))?; },
            "mono.file-storage-host-service" => {
                let root = crate::paths::data(app.path()).map_err(|_| HostError::new(ErrorCode::Internal, "Application storage directory unavailable"))?.join("storage-files");
                if let Ok(files) = host::file_operations::managed_directory(root, life, registry) {
                    optional(host::storage_files::mount(app, db, life, registry, files))?;
                }
                host::reporting::bootstrap(app, db, life, registry);
            },
            "mono.artwork-host-service" => { optional(host::artwork::mount(db, life, registry, host::artwork::implementations(app)))?; },
            "mono.background-media-host-service" => { optional(host::background_media::mount(db, life, registry, host::background_media::implementations(app)))?; },
            _ => return Err(HostError::invalid("Unknown compiled host entry")),
        }
    }
    Ok(())
}
