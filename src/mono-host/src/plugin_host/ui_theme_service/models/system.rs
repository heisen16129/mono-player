use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct WallpaperThemeColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub path: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SystemThemeState {
    pub mode: String,
    #[serde(rename = "appsUseLightTheme")]
    pub apps_use_light_theme: bool,
    #[serde(rename = "systemUsesLightTheme")]
    pub system_uses_light_theme: bool,
    #[serde(rename = "wallpaperColor")]
    pub wallpaper_color: Option<WallpaperThemeColor>,
}



