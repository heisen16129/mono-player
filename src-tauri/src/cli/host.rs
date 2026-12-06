use super::{transport, Result};
use serde_json::Value;
use tauri::Manager;

pub(super) fn run(address: &str, sid: &str, profile: String) -> Result<()> {
    let address = address.to_owned();
    let sid = sid.to_owned();
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    tauri::Builder::default().setup(move |app| {
        crate::application::initialize_with_library_lock(app, true, mount_subprocess)?;
        app.manage(super::online::Results::default());
        activate_command_plugin(app.handle(), &profile)?;
        transport::start(app.handle(), address, sid, profile, "cli")?;
        let handle = app.handle().clone();
        tauri::async_runtime::spawn_blocking(move || {
            use crate::plugin_host::{commands::{HostState, reconcile_startup_nodes}, node_runtime};
            let state = handle.state::<HostState>();
            let enabled = state.lifecycle.lock().ok()
                .is_some_and(|life| node_runtime::lifecycle::lease(&life).is_ok());
            if enabled {
                reconcile_startup_nodes(&handle, &state);
            }
        });
        Ok(())
    }).build(context)?.run(|app, event| {
        if let tauri::RunEvent::ExitRequested { code: None, api, .. } = &event { api.prevent_exit(); }
        if matches!(event, tauri::RunEvent::Exit) { crate::application::shutdown(app); }
    });
    Ok(())
}

fn mount_subprocess(app: &tauri::AppHandle) -> Result<()> {
    use crate::plugin_host::{commands::HostState, subprocess};
    let state = app.state::<HostState>();
    let storage = state.domains.as_ref().ok_or("Plugin catalog could not be opened")?;
    let mut life = state.lifecycle.lock().map_err(|_| "Plugin lifecycle is unavailable")?;
    let mut registry = state.remote_services.lock().map_err(|_| "Service registry is unavailable")?;
    subprocess::remote::mount(
        storage, &mut life, &mut registry, state.subprocess.clone(),
        std::sync::Arc::downgrade(&state.remote_services),
    ).map_err(|error| error.message)?;
    Ok(())
}

fn activate_command_plugin(app: &tauri::AppHandle, profile: &str) -> Result<()> {
    use crate::plugin_host::{commands::HostState, manifest::{self, Trust}, repository};
    use sha2::{Digest, Sha256};
    let source = crate::plugin_host::profile::cli_profiles().iter().find(|(name, _)| *name == profile)
        .ok_or("Unknown CLI profile")?.1;
    let config: Value = serde_json::from_str(source)?;
    let state = app.state::<HostState>();
    let storage = state.domains.as_ref().ok_or("Plugin catalog could not be opened")?;
    let mut life = state.lifecycle.lock().map_err(|_| "Plugin lifecycle is unavailable")?;
    let mut registry = state.remote_services.lock().map_err(|_| "Service registry is unavailable")?;
    use crate::plugin_host::{file_operations, storage_files};
    for entry in config["entries"].as_array().ok_or("Invalid CLI profile")? {
        match entry["id"].as_str() {
            Some("mono.subprocess") => continue, // Mounted before workers are started.
            Some("mono.gateway") => {
                crate::plugin_host::gateway_runtime::ensure(storage, &mut life).map_err(|error| error.message)?;
            }
            Some("mono.plugin-manager-service") => {
                crate::plugin_host::plugin_manager_service::mount(app, storage, &mut life, &mut registry)
                    .map_err(|error| error.message)?;
            }
            Some("mono.node-runtime") => {
                crate::plugin_host::node_runtime::lifecycle::ensure(storage, &mut life)
                    .map_err(|error| error.message)?;
            }
            Some("mono.file-operations-backend") => {
                file_operations::mount(storage, &mut life, &mut registry, file_operations::implementations(app))
                    .map_err(|error| error.message)?;
            }
            Some("mono.storage-files-backend") => {
                let files = file_operations::managed_directory(app.path().app_data_dir()?.join("storage-files"), &life, &registry)
                    .map_err(|error| error.message)?;
                storage_files::mount(storage, &mut life, &mut registry, storage_files::implementations(app, files))
                    .map_err(|error| error.message)?;
            }
            Some("mono.library-backend") => {
                use crate::plugin_host::library_remote as library;
                library::mount(storage, &mut life, &mut registry,
                    library::implementations(app, library::operations::dispatch)).map_err(|error| error.message)?;
            }
            Some("mono.playback-backend") => {
                use crate::plugin_host::playback_remote as playback;
                playback::mount(storage, &mut life, &mut registry,
                    playback::implementations(app, playback::operations::dispatch)).map_err(|error| error.message)?;
            }
            Some("mono.download-backend") => {
                use crate::plugin_host::downloads_remote as downloads;
                downloads::mount(storage, &mut life, &mut registry,
                    downloads::implementations(app, downloads::operations::dispatch)).map_err(|error| error.message)?;
            }
            Some("mono.js-runtime") => {
                crate::plugin_host::js_runtime::lifecycle::ensure(storage, &mut life)
                    .map_err(|error| error.message)?;
            }
            Some("mono.music-source-service") => {
                use crate::plugin_host::sources_remote as sources;
                sources::mount(storage, &mut life, &mut registry,
                    sources::implementations(app, sources::operations::dispatch)).map_err(|error| error.message)?;
            }
            Some("mono.cli-transport") => continue, // Starts after the command handler is ready.
            Some("mono.cli") => {
                let bytes = include_bytes!("manifest.json");
                let manifest = manifest::parse(bytes, Trust::Builtin, env!("CARGO_PKG_VERSION")).map_err(|error| error.message)?;
                let revision = format!("{:x}", Sha256::digest(bytes));
                repository::install(storage, &manifest, &revision, Trust::Builtin).map_err(|error| error.message)?;
                repository::authorize(storage, &manifest.id, &revision, &manifest.permissions).map_err(|error| error.message)?;
                let instance = life.start_background(&manifest.id, &revision, manifest.permissions.into_iter().collect()).map_err(|error| error.message)?;
                life.ready(&manifest.id, &instance.instance_id).map_err(|error| error.message)?;
            }
            _ => return Err("Unknown CLI profile entry".into()),
        }
    }
    Ok(())
}
