//! Business host shared by desktop and browser carriers.
use crate::{database,player,plugin_host,plugin_host_core,scanner,sleep_timer,themes,wallpaper_engine,workers};
use crate::state::AppState;
use std::sync::Mutex;
use tauri::Manager;

pub(crate) fn initialize(app:&mut tauri::App)->Result<(),Box<dyn std::error::Error>> {
            let app_data_dir = app.path().app_data_dir()?;
            let audio_cache_dir = app.path().app_cache_dir()?;
            plugin_host::storage_files::local::create_dir_all(&app_data_dir)?;
            app.manage(plugin_host::storage::domain::Domains::open(&app_data_dir).map_err(std::io::Error::other)?);
            let mut plugin_host = plugin_host::commands::HostState::new_domains(app_data_dir.join("plugin-packages"),app.state::<plugin_host::storage::domain::Domains>().inner().clone())
                .unwrap_or_else(|error| {
                    eprintln!("[plugin-host] persistent storage unavailable: {:?}: {}; plugin activation requires recovery",error.code,error.message);
                    plugin_host::commands::HostState::unavailable()
                });
            plugin_host.backend = Some(plugin_host_core::dispatch);
            plugin_host.deferred_backend = Some(plugin_host_core::dispatch_deferred);
            plugin_host.library_remote_backend = Some(plugin_host_core::library_remote);
            plugin_host.playback_remote_backend = Some(plugin_host_core::playback_remote);
            plugin_host.downloads_remote_backend = Some(plugin_host_core::downloads_remote);
            plugin_host.sleep_timer_remote_backend = Some(sleep_timer::dispatch_remote);
            plugin_host.sources_remote_backend = Some(plugin_host_core::sources_remote);
            plugin_host.track_info_remote_backend = Some(plugin_host_core::track_info_remote);
            plugin_host.local_lyrics_remote_backend = Some(plugin_host_core::local_lyrics_remote);
            plugin_host.desktop_remote_backend = Some(plugin_host_core::desktop_remote);
            plugin_host.node.bind_gateway(app.handle().clone());
            app.manage(plugin_host);
            database::downloads_domain::recover(&app.state::<plugin_host::storage::domain::Domains>(),&plugin_host::storage::sqlite::Control::new(plugin_host::requests::Deadline::after(std::time::Duration::from_secs(30)))).map_err(std::io::Error::other)?;
            app.manage(AppState {download_mutation:Mutex::new(()) });
            app.manage(player::PlayerState::new(audio_cache_dir.clone()));
            app.manage(workers::audio::AudioWorkerState::start(
                app.state::<plugin_host::commands::HostState>().subprocess.clone(),
                player::online_audio_cache_dir(&audio_cache_dir),
            )?);
            player::cache_settings::initialize(app.handle()).map_err(std::io::Error::other)?;
            app.manage(workers::download::DownloadWorkerState::start(
                app.handle().clone(),
            )?);
            app.manage(workers::scanner::ScanWorkerState::new(app.state::<plugin_host::commands::HostState>().subprocess.clone()));
            app.manage(scanner::batch::ScanBatchState::default());
            app.manage(sleep_timer::SleepTimerState::default());
            app.manage(wallpaper_engine::WallpaperEngineState::default());
            themes::start_system_theme_watcher(app.handle().clone());
    Ok(())
}

/// Both carriers release the same business host in the same order.
pub(crate) fn shutdown(app:&tauri::AppHandle) {
                plugin_host::reporting::shutdown(app);
                workers::audio::shutdown(app);
                plugin_host::runtime_maintenance::shutdown(app);
                player::session::save_logged(app);
                wallpaper_engine::shutdown(app);
                if let Some(sqlite)=app.try_state::<plugin_host::storage::domain::Domains>() {
                    let control=plugin_host::storage::sqlite::Control::new(plugin_host::requests::Deadline::after(std::time::Duration::from_secs(2)));
                    if let Err(error)=sqlite.close(&control){eprintln!("[storage-sqlite] close failed: {error}");}
                }
}
