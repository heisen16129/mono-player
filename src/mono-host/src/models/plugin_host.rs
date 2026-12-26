#[path = "plugin_host/desktop_presentation.rs"]
pub mod desktop_presentation;
#[path = "plugin_host/desktop_actions.rs"]
pub mod desktop_actions;
#[path = "plugin_host/desktop_window.rs"]
pub mod desktop_window;
#[path = "plugin_host/source_search.rs"]
pub mod source_search;
use serde::{Deserialize, Serialize};
#[path = "plugin_host/time.rs"]
pub mod time;
#[path = "plugin_host/config.rs"]
pub mod config;
#[path = "plugin_host/operations.rs"]
pub mod operations;
#[path = "plugin_host/remote.rs"]
pub mod remote;
#[path = "plugin_host/music_provider.rs"]
pub mod music_provider;
#[path = "plugin_host/lyrics_provider.rs"]
pub mod lyrics_provider;
#[path = "plugin_host/source_origin.rs"]
pub mod source_origin;

// Native carriers share one public error definition; no string conversion layer.
pub use mono_ipc_protocol::{API_VERSION, ErrorCode, RemoteError as HostError, Request};
pub type Result<T> = std::result::Result<T, HostError>;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Runtime {
    Rust,
    Client,
    HostJs,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ServiceRequirement {
    pub service_id: String,
    pub version: String,
    #[serde(default)]
    pub optional: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ServiceExport {
    pub service_id: String,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PackageSlotKind { Single, List, Keyed, Chain }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PackageSlotView { Label, Page, Config, DefaultBackground, PageDialog }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackageSlotContribution {
    pub id: String,
    pub slot: String,
    pub kind: PackageSlotKind,
    pub label: String,
    pub view: PackageSlotView,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requires_background: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings_card: Option<bool>,
    pub key: Option<String>,
    pub order: Option<i32>,
    pub fields: Option<Vec<String>>,
    pub renderer_ids: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub config_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renderer_thumbnails: Option<std::collections::BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<PackageSlotAction>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct PackageSlotAction {
    pub service_id:String,
    pub method:String,
    pub params:serde_json::Value,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub visible_when:Option<PackageSlotCondition>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub after:Option<PackageSlotAfter>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct PackageSlotCondition {
    pub service_id:String,
    pub method:String,
    pub params:serde_json::Value,
    pub equals:serde_json::Value,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all="kebab-case")]
pub enum PackageSlotAfter { Dismiss, Show }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LyricsImageSource {
    pub key: String,
    pub custom: String,
    pub fallback: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LyricsImageControl {
    pub storage_key: String,
    pub group: String,
    pub label: String,
    pub kind: Option<String>,
    pub single: Option<bool>,
    pub preview_slots: Option<u8>,
    pub round: Option<bool>,
    pub source: Option<LyricsImageSource>,
    pub enabled_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackageLyricsStyle {
    pub id: String,
    pub name: String,
    pub variant: u32,
    pub storage_key: String,
    pub edge_to_edge: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill_preview: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expanded_settings: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle_tracks: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail_webp: Option<String>,
    pub fields: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub image_controls: Vec<LyricsImageControl>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub deferred_fields: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub private_fields: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LoopbackConnection {
    pub service_id: String,
    pub port: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LyricsPresentation {
    pub edge_to_edge: Option<bool>,
    pub cover_thumbnail: Option<bool>,
    pub thumbnail_accent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail_webp: Option<String>,
    pub animation_fields: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModuleManifest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lyrics_presentation: Option<LyricsPresentation>,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub source_contracts: std::collections::BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remote_contract: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub http: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub loopback_connection: Option<LoopbackConnection>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ui_slots: Vec<PackageSlotContribution>,
    pub id: String,
    pub runtime: Runtime,
    pub entry: String,
    pub required: bool,
    #[serde(default)]
    pub requires: Vec<ServiceRequirement>,
    #[serde(default)]
    pub provides: Vec<ServiceExport>,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub private_services: std::collections::BTreeMap<String, Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub desktop_card: Option<DesktopCard>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lyrics_renderer: Option<bool>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lyrics_styles: Vec<PackageLyricsStyle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lyrics_background: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub desktop_wallpaper: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopCard { pub name: String, pub width: u32, pub height: u32 }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackageTheme {
    pub id: String,
    pub name: String,
    pub author: String,
    pub palette: ThemePalette,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backdrop: Option<PackageThemeBackdrop>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region_backgrounds: Option<PackageThemeRegions>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<PackageThemeArtwork>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackageThemeArtwork {
    pub background: String,
    pub preview: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub video: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackageThemeRegions {
    pub menu: Option<String>,
    pub content: Option<String>,
    pub player: Option<String>,
}

impl PackageThemeRegions {
    pub fn colors(&self) -> [(&'static str, Option<&String>); 3] {
        [
            ("menu", self.menu.as_ref()),
            ("content", self.content.as_ref()),
            ("player", self.player.as_ref()),
        ]
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PackageThemeBackdrop {
    StartupLight,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ThemePalette {
    pub background: String,
    pub surface: String,
    pub text: String,
    pub muted: String,
    pub accent: String,
    pub border: String,
    pub selected: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LanguagePack {
    pub locale: String,
    pub name: String,
    pub messages: std::collections::BTreeMap<String, std::collections::BTreeMap<String, String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_webp: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub experimental: Option<bool>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub themes: Vec<PackageTheme>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language_pack: Option<LanguagePack>,
    pub schema_version: u32,
    pub api_version: u32,
    pub id: String,
    pub name: String,
    pub version: String,
    pub min_host_version: String,
    pub data_version: u32,
    pub permissions: Vec<String>,
    pub modules: Vec<ModuleManifest>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub config_schema: Option<config::ConfigSchema>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum DesiredState {
    Enabled,
    Disabled,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum RuntimeState {
    Starting,
    Waiting,
    Running,
    Stopping,
    Stopped,
    Failed,
}


#[path = "plugin_host/source_download.rs"]
pub mod source_download;
