pub use crate::{manifest,lifecycle,dependencies};
pub mod gateway;
pub mod requests;
pub mod file_operations;
pub mod storage_files;
pub mod configuration;
pub mod repository;
pub mod storage;
pub mod remote;
pub mod library_remote;
pub mod downloads_remote;
pub mod playback_remote;
pub mod history_remote;
pub mod favorite_host_service;
pub mod playlist_host_service;
pub mod sources_remote;
pub mod plugin_actions;
pub mod host_js;
pub mod runtime_log;
pub mod js_runtime;
#[cfg(any(windows,target_os="linux",target_os="macos"))]
pub mod subprocess;
pub mod archive;
pub mod package;
pub mod ui_build;
pub mod trusted_ui;
pub mod gateway_runtime;
mod runtime_maintenance;
mod core_state;
pub use core_state::CoreState;
pub mod audio_transcode_service;
pub mod cache_host_service;
pub mod audio_effects_host;
pub mod audio_output_service;
pub mod mono_audio_effects;
pub use crate::track_mix_format;
pub mod third_party_startup;
pub mod web;
pub mod http_server;
pub mod artwork;
pub mod audio_effects_service;
pub mod background_media;
pub mod event_reporting;
pub mod local_lyrics_remote;
pub mod playback_queue_service;
pub mod sleep_timer_remote;
pub mod track_info_remote;
pub mod settings_remote;
pub mod ui_theme_service;
pub mod ui_language_service;
pub mod reporting;
pub mod runtime_entries;
pub mod profile;
pub mod interface_switch_service;
pub mod plugin_manager_service;
pub mod builtins;
pub mod startup_styles;
pub mod catalog_management;
pub mod installer;
pub mod uninstaller;
pub mod service_events;
pub mod desktop_presentation;
pub mod host_operations;
pub mod trusted_ui_commands;
pub mod windows;
pub mod commands;

fn retired_builtin(id:&str)->bool{matches!(id,"mono.log-reporting"|"mono.log-reporting-host-service"|"mono.node-runtime"|"mono.cli-transport"|"mono.webserver"|"mono.window-host-service"|"mono.shortcut-host.service"|runtime_log::FORMER_SERVICE)}

pub mod desktop_remote;

pub mod desktop_services;

pub mod wallpaper_backend;

pub mod wallpaper_remote;

pub(crate) mod tray_contributions;
