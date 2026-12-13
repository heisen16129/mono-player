//! Business host shared by desktop and browser carriers.
use crate::{plugin_host::playback_remote::player as player,plugin_host,plugin_host::library_remote::scanner as scanner,plugin_host::sleep_timer_remote::sleep_timer as sleep_timer,plugin_host::ui_theme_service::themes as themes,plugin_host::wallpaper_remote::wallpaper_engine as wallpaper_engine,workers};
use crate::plugin_host::downloads_remote::state::DownloadState;
use tauri::Manager;

pub(crate) fn initialize(app:&mut tauri::App)->Result<(),Box<dyn std::error::Error>> {
    initialize_with_library_lock(app, false, |_| Ok(()))
}

pub(crate) fn initialize_with_library_lock(
    app: &mut tauri::App,
    exclusive: bool,
    before_workers: impl FnOnce(&tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>>,
) -> Result<(), Box<dyn std::error::Error>> {
            let app_data_dir = crate::paths::data(app.path())?;
            let audio_cache_dir = crate::paths::cache(app.path())?;
            plugin_host::storage_files::local::create_dir_all(&app_data_dir)?;
            let library_lock = std::fs::OpenOptions::new().read(true).write(true).create(true)
                .truncate(false).open(app_data_dir.join("library-host.lock"))?;
            let locked = if exclusive { library_lock.try_lock() } else { library_lock.try_lock_shared() };
            locked.map_err(|error| std::io::Error::other(format!("Mono library is in use or cannot be locked: {error}")))?;
            app.manage(library_lock);
            app.manage(plugin_host::storage::domain::Domains::open(&app_data_dir).map_err(std::io::Error::other)?);
            if !exclusive {
                plugin_host::runtime_log::begin_startup(app.state::<plugin_host::storage::domain::Domains>().inner());
            }
            let mut plugin_host = plugin_host::commands::HostState::new_domains(app_data_dir.join("plugin-packages"),app.state::<plugin_host::storage::domain::Domains>().inner().clone())
                .unwrap_or_else(|error| {
                    plugin_host::runtime_log::write("error", "startup", format_args!("[plugin-host] persistent storage unavailable: {:?}: {}; plugin activation requires recovery",error.code,error.message));
                    plugin_host::commands::HostState::unavailable()
                });
            plugin_host.library_remote_backend = Some(crate::plugin_host::library_remote::operations::dispatch);
            plugin_host.playback_remote_backend = Some(crate::plugin_host::playback_remote::operations::dispatch);
            plugin_host.downloads_remote_backend = Some(crate::plugin_host::downloads_remote::operations::dispatch);
            plugin_host.sleep_timer_remote_backend = Some(sleep_timer::dispatch_remote);
            plugin_host.sources_remote_backend = Some(crate::plugin_host::sources_remote::operations::dispatch);
            plugin_host.track_info_remote_backend = Some(crate::plugin_host::track_info_remote::operations::track_info::dispatch);
            plugin_host.local_lyrics_remote_backend = Some(crate::plugin_host::local_lyrics_remote::operations::dispatch);
            plugin_host.desktop_remote_backend = Some(crate::plugin_host::desktop_remote::operations::dispatch);
            plugin_host.node_runtime.bind_gateway(app.handle().clone());
            app.manage(plugin_host);
            before_workers(app.handle())?;
            plugin_host::downloads_remote::repository::downloads_domain::recover(&app.state::<plugin_host::storage::domain::Domains>(),&plugin_host::storage::sqlite::Control::new(plugin_host::requests::Deadline::after(std::time::Duration::from_secs(30)))).map_err(std::io::Error::other)?;
            app.manage(DownloadState::new()?);
            app.manage(player::PlayerState::new(audio_cache_dir.clone()));
            app.manage(plugin_host::playback_remote::audio::AudioWorkerState::start(
                app.state::<plugin_host::commands::HostState>().subprocess.clone(),
                player::online_audio_cache_dir(&audio_cache_dir),
            )?);
            if let Err(error) = player::volume::restore(app.handle()) {
                plugin_host::runtime_log::write("warn", "startup", format_args!("[playback-volume] unable to restore volume: {error}"));
            }
            plugin_host::cache_host_service::directory::initialize(app.handle()).map_err(std::io::Error::other)?;
            if let Err(error) = player::session::restore(app.handle(), !exclusive) {
                plugin_host::runtime_log::write("warn", "startup", format_args!("[playback-session] unable to restore playback: {error}"));
            }
            app.manage(plugin_host::downloads_remote::worker::DownloadWorkerState::start(
                app.handle().clone(),
            )?);
            app.manage(workers::scanner::ScanWorkerState::new(app.state::<plugin_host::commands::HostState>().subprocess.clone()));
            app.manage(scanner::batch::ScanBatchState::default());
            app.manage(sleep_timer::SleepTimerState::default());
            app.manage(wallpaper_engine::WallpaperEngineState::default());
            themes::start_system_theme_watcher(app.handle().clone());
            plugin_host::runtime_log::write("info", "startup", format_args!("[mono.startup] Host initialization complete"));
    Ok(())
}

/// Both carriers release the same business host in the same order.
pub(crate) fn shutdown(app:&tauri::AppHandle) {
                plugin_host::third_party_startup::close(&app.state::<plugin_host::commands::HostState>());
                plugin_host::reporting::shutdown(app);
                player::session::save_on_shutdown(app);
                plugin_host::playback_remote::audio::shutdown(app);
                plugin_host::runtime_maintenance::shutdown(app);
                wallpaper_engine::shutdown(app);
                plugin_host::runtime_log::shutdown();
                if let Some(sqlite)=app.try_state::<plugin_host::storage::domain::Domains>() {
                    let control=plugin_host::storage::sqlite::Control::new(plugin_host::requests::Deadline::after(std::time::Duration::from_secs(2)));
                    if let Err(error)=sqlite.close(&control){eprintln!("[storage-sqlite] close failed: {error}");}
                }
}
