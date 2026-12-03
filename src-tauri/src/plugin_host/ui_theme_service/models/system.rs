use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub(crate) struct WallpaperThemeColor {
    pub(crate) r: u8,
    pub(crate) g: u8,
    pub(crate) b: u8,
    pub(crate) path: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub(crate) struct SystemThemeState {
    pub(crate) mode: String,
    #[serde(rename = "appsUseLightTheme")]
    pub(crate) apps_use_light_theme: bool,
    #[serde(rename = "systemUsesLightTheme")]
    pub(crate) system_uses_light_theme: bool,
    #[serde(rename = "wallpaperColor")]
    pub(crate) wallpaper_color: Option<WallpaperThemeColor>,
}



