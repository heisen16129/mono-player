pub(crate) mod builtins;
mod builtin_startup;
mod startup_styles;
#[cfg(test)]
#[allow(dead_code)]
mod packager;
pub(crate) mod profile;
pub(crate) mod archive;
pub(crate) mod commands;
pub(crate) mod host_operations;
pub(crate) mod web;
pub(crate) mod desktop_cards;
mod catalog_management;

pub(crate) mod dependencies;
pub(crate) mod gateway;
pub(crate) mod gateway_runtime;
pub(crate) mod library_remote;
pub(crate) mod favorite_host_service;
pub(crate) mod playlist_host_service;
pub(crate) mod playback_remote;
pub(crate) mod cache_host_service;
pub(crate) mod playback_queue_service;
pub(crate) mod downloads_remote;
pub(crate) mod sleep_timer_remote;
pub(crate) mod sources_remote;
pub(crate) mod local_lyrics_remote;
pub(crate) mod track_info_remote;
pub(crate) mod desktop_remote;
pub(crate) mod settings_remote;
pub(crate) mod background_media;
pub(crate) mod artwork;
pub(crate) mod installer;

pub(crate) mod lifecycle;
pub(crate) mod manifest;
pub(crate) mod package;

pub(crate) mod pages;
pub(crate) mod repository;
pub(crate) mod windows;
pub(crate) mod wallpaper_backend;
pub(crate) mod uninstaller;
pub(crate) mod storage;
pub(crate) mod storage_files;
pub(crate) mod otel;
pub(crate) mod reporting;
pub(crate) mod event_reporting;
/// Removed builtins may still be named in older profiles or stored package rows.
fn retired_reporting_builtin(id: &str) -> bool {
    matches!(id, "mono.log-reporting" | "mono.log-reporting-host-service" | runtime_log::FORMER_SERVICE)
}
pub(crate) mod runtime_log;
pub(crate) mod file_operations;
pub(crate) mod configuration;
pub(crate) mod requests;
pub(crate) mod service_events;


pub(crate) mod node_runtime;
#[cfg(any(windows,target_os="linux",target_os="macos"))]
pub(crate) mod subprocess;
pub(crate) mod runtime_quota;
pub(crate) mod runtime_entries;
pub(crate) mod third_party_startup;
pub(crate) mod runtime_maintenance;
pub(crate) mod remote;

pub(crate) mod desktop_presentation;

pub(crate) mod trusted_ui;
pub(crate) mod trusted_ui_commands;

pub(crate) mod ui_theme_service;
pub(crate) mod history_remote;
pub(crate) mod wallpaper_remote;

pub(crate) mod ui_language_service;


pub(crate) mod plugin_manager_service;
mod interface_switch_service;
mod page_dialog_service;
mod plugin_actions;

pub(crate) mod audio_output_service;
pub(crate) mod host_js;
pub(crate) mod audio_effects_service;
pub(crate) mod mono_audio_effects;
pub(crate) mod audio_effects_host;

pub(crate) mod tray_contributions;

pub(crate) mod js_runtime;
