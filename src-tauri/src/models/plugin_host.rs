#[path = "plugin_host/desktop_presentation.rs"]
pub(crate) mod desktop_presentation;
#[path = "plugin_host/desktop_actions.rs"]
pub(crate) mod desktop_actions;
#[path = "plugin_host/desktop_window.rs"]
pub(crate) mod desktop_window;
#[path = "plugin_host/source_search.rs"]
pub(crate) mod source_search;
use serde::{Deserialize, Serialize};
use serde_json::Value;
#[path = "plugin_host/time.rs"]
pub(crate) mod time;
#[path = "plugin_host/config.rs"]
pub(crate) mod config;
#[path = "plugin_host/operations.rs"]
pub(crate) mod operations;
#[path = "plugin_host/remote.rs"]
pub(crate) mod remote;
#[path = "plugin_host/music_provider.rs"]
pub(crate) mod music_provider;
#[path = "plugin_host/lyrics_provider.rs"]
pub(crate) mod lyrics_provider;
#[path = "plugin_host/source_origin.rs"]
pub(crate) mod source_origin;

pub(crate) const API_VERSION: u32 = 2;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub(crate) enum ErrorCode {
    Cancelled,
    InvalidArgument,
    Unsupported,
    PermissionDenied,
    NotFound,
    Conflict,
    PluginDisabled,
    ServiceUnavailable,
    Internal,
}

impl ErrorCode {
    pub(crate) fn response_code(&self) -> u8 {
        match self {
            Self::Cancelled => 2,
            Self::InvalidArgument => 3,
            Self::Unsupported => 4,
            Self::PermissionDenied => 5,
            Self::NotFound => 6,
            Self::Conflict => 7,
            Self::PluginDisabled => 8,
            Self::ServiceUnavailable => 9,
            Self::Internal => 10,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct HostError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Value>,
}

impl HostError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidArgument, message)
    }
}

pub(crate) type Result<T> = std::result::Result<T, HostError>;

impl std::fmt::Display for HostError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.message)
    }
}
impl std::error::Error for HostError {}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Runtime {
    Rust,
    TrustedWeb,
    IsolatedWeb,
    Node,
    HostJs,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ServiceRequirement {
    pub service_id: String,
    pub version: String,
    #[serde(default)]
    pub optional: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ServiceExport {
    pub service_id: String,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum ServiceMode { Generic }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PackageSlotKind { Single, List, Keyed, Chain }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PackageSlotView { Label, Page, Config, DefaultBackground, PageDialog }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PackageSlotContribution {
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
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct LyricsImageSource {
    pub key: String,
    pub custom: String,
    pub fallback: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct LyricsImageControl {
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
pub(crate) struct PackageLyricsStyle {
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
pub(crate) struct LoopbackConnection {
    pub service_id: String,
    pub port: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct LyricsPresentation {
    pub edge_to_edge: Option<bool>,
    pub cover_thumbnail: Option<bool>,
    pub thumbnail_accent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail_webp: Option<String>,
    pub animation_fields: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ModuleManifest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lyrics_presentation: Option<LyricsPresentation>,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub source_contracts: std::collections::BTreeMap<String, String>,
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
    pub service_mode: Option<ServiceMode>,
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
pub(crate) struct DesktopCard { pub name: String, pub width: u32, pub height: u32 }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PackageTheme {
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
pub(crate) struct PackageThemeArtwork {
    pub background: String,
    pub preview: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub video: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PackageThemeRegions {
    pub menu: Option<String>,
    pub content: Option<String>,
    pub player: Option<String>,
}

impl PackageThemeRegions {
    pub(crate) fn colors(&self) -> [(&'static str, Option<&String>); 3] {
        [
            ("menu", self.menu.as_ref()),
            ("content", self.content.as_ref()),
            ("player", self.player.as_ref()),
        ]
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum PackageThemeBackdrop {
    StartupLight,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ThemePalette {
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
pub(crate) struct LanguagePack {
    pub locale: String,
    pub name: String,
    pub messages: std::collections::BTreeMap<String, std::collections::BTreeMap<String, String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Manifest {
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
pub(crate) enum DesiredState {
    Enabled,
    Disabled,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum RuntimeState {
    Starting,
    Waiting,
    Running,
    Stopping,
    Stopped,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Request {
    pub api_version: u32,
    pub request_id: String,
    pub method: String,
    pub params: Value,
}

#[path = "plugin_host/source_download.rs"]
pub(crate) mod source_download;
