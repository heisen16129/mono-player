use crate::api_response::ApiResponse;
use crate::plugin_host::ui_theme_service::models::custom_theme::{CustomTheme, ThemeSnapshot};
use serde_json::{Map, Value, json};
use std::collections::HashSet;
use tauri::{AppHandle, Manager};
use crate::models::plugin_host::{DesiredState, PackageTheme, PackageThemeBackdrop};
use crate::plugin_host::repository::Package;

const PACKAGE_PREFIX: &str = "custom:plugin:";

fn package_theme(plugin_id: &str, revision: &str, theme: &PackageTheme) -> CustomTheme {
    let palette = &theme.palette;
    let primary = palette.primary.as_ref().unwrap_or(&palette.accent);
    let mut variables = std::collections::HashMap::new();
    for (keys, color) in [
        (&["bg-canvas", "bg-page", "bg-workspace", "shell-bg", "startup-bg", "lyrics-bg"][..], &palette.background),
        (&["bg-sidebar", "bg-panel", "library-bg", "bg-input", "player-bg", "volume-bg", "progress-thumb-border"][..], &palette.surface),
        (&["text-primary", "text-body"][..], &palette.text),
        (&["text-secondary", "text-muted", "icon-muted", "volume-text"][..], &palette.muted),
        (&["button-primary", "border-strong", "accent-blue", "lyrics-current"][..], primary),
        (&["volume-fill", "volume-thumb", "progress-fill", "progress-thumb", "scrollbar-thumb-hover"][..], &palette.accent),
        (&["border", "border-soft", "library-border", "window-border", "volume-track", "progress-track", "scrollbar-thumb"][..], &palette.border),
        (&["bg-selected", "bg-hover", "lyrics-glow-left", "lyrics-glow-right", "progress-thumb-ring"][..], &palette.selected),
    ] {
        variables.extend(keys.iter().map(|key| (format!("--smw-{key}"), color.clone())));
    }
    if theme.backdrop == Some(PackageThemeBackdrop::StartupLight) {
        variables.insert("--smw-shell-backdrop".into(), "startupLight".into());
    }
    if let Some(regions) = &theme.region_backgrounds {
        variables.insert("--smw-shell-shared-background".into(), "1".into());
        for (region, color) in regions.colors() {
            if let Some(color) = color {
                variables.insert(format!("--smw-region-{region}-bg"), color.clone());
            }
        }
    }
    if theme.artwork.is_some() {
        variables.insert("--smw-shell-package-artwork".into(), "1".into());
        variables.insert("--smw-shell-shared-background".into(), "1".into());
        if theme.artwork.as_ref().and_then(|art| art.video.as_ref()).is_some() {
            variables.insert("--smw-shell-package-video".into(),
                super::super::background_media::protocol::package_theme_url(plugin_id, &theme.id, revision, "video"));
        }
    }
    let resource = |slot| theme.artwork.as_ref().map(|_| {
        super::super::background_media::protocol::package_theme_url(plugin_id, &theme.id, revision, slot)
    });
    CustomTheme {
        id: format!("{PACKAGE_PREFIX}{plugin_id}:{}", theme.id),
        name: theme.name.clone(),
        author: theme.author.clone(),
        variables,
        preview: resource("preview"),
        background: resource("background"),
        background_opacity: None,
    }
}

fn catalog_themes(packages: &[Package]) -> Vec<CustomTheme> {
    packages.iter()
        .filter(|pkg| pkg.desired == DesiredState::Enabled && pkg.data_version == pkg.manifest.data_version)
        .flat_map(|pkg| pkg.manifest.themes.iter().map(|theme| package_theme(&pkg.manifest.id, &pkg.revision, theme)))
        .collect()
}

fn installed_themes(app: &AppHandle) -> Result<Vec<CustomTheme>, String> {
    use super::super::{requests::Deadline, storage::{domain::{Domains, package_catalog}, sqlite::Control}};
    let Some(domains) = app.try_state::<Domains>() else { return Ok(Vec::new()); };
    let control = Control::new(Deadline::after(std::time::Duration::from_secs(5)));
    let packages = package_catalog::list(&domains, &control).map_err(|error| error.message)?;
    Ok(catalog_themes(&packages))
}

pub(crate) const KEY: &str = "mono-player-custom-themes";
const STARTUP_KEY: &str = "mono-player-startup-theme";

impl CustomTheme {
    pub(crate) fn validate(&mut self) -> Result<(), String> {
        self.id = self.id.trim().to_owned();
        self.name = self.name.trim().to_owned();
        self.author = self.author.trim().to_owned();
        if !self.id.starts_with("custom:") || self.id.len() <= 7 || self.name.is_empty() {
            return Err("主题 ID 或名称无效".into());
        }
        if self.variables.iter().any(|(key, _)| !key.starts_with("--") || key.len() <= 2 || key.chars().any(char::is_whitespace)) {
            return Err("主题样式变量名称无效".into());
        }
        if self.background_opacity.is_some_and(|v| !v.is_finite() || !(0.0..=1.0).contains(&v)) {
            return Err("主题背景透明度必须在 0 到 1 之间".into());
        }
        Ok(())
    }
}

fn snapshot(values: &Map<String, Value>, installed: Vec<CustomTheme>) -> ThemeSnapshot {
    let mut seen = HashSet::new();
    let mut themes: Vec<CustomTheme> = values.get(KEY).and_then(Value::as_array).into_iter().flatten()
        .filter_map(|value| serde_json::from_value::<CustomTheme>(value.clone()).ok())
        .filter_map(|mut theme| {
            theme.validate().ok()?;
            (!theme.id.starts_with(PACKAGE_PREFIX) && seen.insert(theme.id.clone())).then_some(theme)
        })
        .collect();
    themes.extend(installed);
    let selected = values.get(STARTUP_KEY).and_then(Value::as_str).unwrap_or("blueWhite");
    let active_theme = if matches!(selected, "blueWhite" | "pink") || themes.iter().any(|theme| theme.id == selected) { selected } else { "blueWhite" }.to_owned();
    ThemeSnapshot { themes, active_theme }
}


fn save_snapshot(values: &mut Map<String, Value>, state: &ThemeSnapshot) -> Result<(), String> {
    values.insert(KEY.into(), serde_json::to_value(state.themes.iter().filter(|theme| !theme.id.starts_with(PACKAGE_PREFIX)).collect::<Vec<_>>()).map_err(|e| e.to_string())?);
    values.insert(STARTUP_KEY.into(), json!(state.active_theme));
    Ok(())
}

fn upsert(values: &mut Map<String, Value>, installed: Vec<CustomTheme>, mut theme: CustomTheme, activate: bool) -> Result<ThemeSnapshot, String> {
    theme.validate()?;
    if theme.id.starts_with(PACKAGE_PREFIX) { return Err("Package themes cannot be edited".into()); }
    let mut state = snapshot(values, installed);
    state.themes.retain(|item| item.id != theme.id);
    if activate { state.active_theme = theme.id.clone(); }
    state.themes.insert(0, theme);
    save_snapshot(values, &state)?;
    Ok(state)
}

fn remove(values: &mut Map<String, Value>, installed: Vec<CustomTheme>, id: &str) -> Result<ThemeSnapshot, String> {
    if id.starts_with(PACKAGE_PREFIX) { return Err("Disable the supplying plugin to remove its theme".into()); }
    let mut state = snapshot(values, installed);
    state.themes.retain(|theme| theme.id != id);
    if state.active_theme == id { state.active_theme = "blueWhite".into(); }
    save_snapshot(values, &state)?;
    Ok(state)
}

fn select(values: &mut Map<String, Value>, installed: Vec<CustomTheme>, id: &str) -> Result<ThemeSnapshot, String> {
    let mut state = snapshot(values, installed);
    if !matches!(id, "blueWhite" | "pink") && !state.themes.iter().any(|theme| theme.id == id) {
        return Err("主题不存在，请重新选择".into());
    }
    state.active_theme = id.into();
    save_snapshot(values, &state)?;
    Ok(state)
}

pub(crate) fn theme_list(app: AppHandle) -> ApiResponse<ThemeSnapshot> {
    ApiResponse::from_result((|| {
        use crate::{models::{sqlite_domain::Owner,storage_memory::MemorySlot},plugin_host::{storage::{domain::Domains,sqlite::Control},requests::Deadline}};
        let load=|| {
            let installed = installed_themes(&app)?;
            crate::plugin_host::storage::application::store::read_values(&app).map(|values|snapshot(&values, installed))
        };
        if let Some(domains)=app.try_state::<Domains>(){
            domains.cached(Owner::Host,MemorySlot::Themes,Value::Null,&Control::new(Deadline::after(std::time::Duration::from_secs(5))),||load().map_err(|message|crate::models::plugin_host::HostError::new(crate::models::plugin_host::ErrorCode::ServiceUnavailable,message))).map_err(|error|error.message)
        }else{load()}
    })())
}

pub(crate) fn theme_upsert(app: AppHandle, theme: CustomTheme, activate: bool) -> ApiResponse<ThemeSnapshot> {
    publish(&app,installed_themes(&app).and_then(|installed| crate::plugin_host::storage::application::store::update_values(&app, |values| upsert(values, installed, theme, activate))))
}

pub(crate) fn theme_remove(app: AppHandle, id: String) -> ApiResponse<ThemeSnapshot> {
    publish(&app,installed_themes(&app).and_then(|installed| crate::plugin_host::storage::application::store::update_values(&app,|values|remove(values,installed,&id))))
}

pub(crate) fn theme_select(app: AppHandle, id: String) -> ApiResponse<ThemeSnapshot> {
    publish(&app,installed_themes(&app).and_then(|installed| crate::plugin_host::storage::application::store::update_values(&app, |values| select(values, installed, &id))))
}



pub(crate) fn catalog_changed(app: &AppHandle) {
    use crate::{models::{sqlite_domain::Owner,storage_memory::MemoryDomain},plugin_host::storage::domain::Domains};
    if let Some(domains)=app.try_state::<Domains>(){if let Err(error)=domains.invalidate_memory(Owner::Host,MemoryDomain::Themes){eprintln!("[theme] memory invalidation failed: {error}");}}
    super::changed(app);
}

fn publish(app:&AppHandle,result:Result<ThemeSnapshot,String>)->ApiResponse<ThemeSnapshot>{
    if result.is_ok(){ catalog_changed(app); }
    ApiResponse::from_result(result)
}

#[cfg(test)]
mod package_theme_tests {
    use super::*;
    use crate::plugin_host::manifest::{self, Trust};
    fn example() -> Value {
        let bytes = include_bytes!("../../../../../plugins/mono-startup-screen/scan-source/manifest.json");
        let mut example: Value = serde_json::from_slice(bytes).unwrap();
        let theme = example["themes"][0].as_object_mut().unwrap();
        theme.remove("backdrop");
        theme.insert("regionBackgrounds".into(), json!({"player":"#DCDAD6"}));
        example
    }

    fn package() -> Package {
        let manifest = manifest::parse(&serde_json::to_vec(&example()).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).unwrap();
        Package {
            data_version: manifest.data_version,
            desired: DesiredState::Enabled,
            manifest,
            revision: "fixture".into(),
            trust: Trust::Untrusted,
            grants: Vec::new(),
        }
    }

    #[test]
    fn plugin_theme_is_listed_but_requires_explicit_selection() {
        let mut values = Map::new();
        let pkg = package();
        let installed = catalog_themes(std::slice::from_ref(&pkg));
        assert_eq!(installed.len(), 1);
        let id = installed[0].id.clone();
        assert_eq!(installed[0].variables["--smw-button-primary"], "#0A0A0A");
        assert_eq!(installed[0].variables["--smw-progress-fill"], "#FF7500");
        assert!(!installed[0].variables.contains_key("--smw-shell-backdrop"));
        assert_eq!(installed[0].variables["--smw-shell-shared-background"], "1");
        assert_eq!(installed[0].variables["--smw-region-player-bg"], "#DCDAD6");
        assert!(!installed[0].variables.contains_key("--smw-region-menu-bg"));
        assert!(!installed[0].variables.contains_key("--smw-region-content-bg"));
        assert_eq!(snapshot(&values, installed.clone()).active_theme, "blueWhite");
        assert_eq!(select(&mut values, installed.clone(), &id).unwrap().active_theme, id);
        assert_eq!(values[KEY], json!([]));
        assert!(remove(&mut values, installed.clone(), &id).is_err());
        assert!(upsert(&mut values, installed.clone(), installed[0].clone(), true).is_err());
        assert_eq!(snapshot(&values, installed).active_theme, id);
    }

    #[test]
    fn disabled_or_uninstalled_plugin_is_not_a_theme_source() {
        let mut pkg = package();
        let id = catalog_themes(std::slice::from_ref(&pkg))[0].id.clone();
        let mut values = Map::from_iter([(STARTUP_KEY.to_owned(), json!(id))]);
        pkg.desired = DesiredState::Disabled;
        assert!(catalog_themes(&[pkg]).is_empty());
        assert_eq!(snapshot(&values, vec![]).active_theme, "blueWhite");
        assert!(select(&mut values, vec![], &id).is_err());
    }

    #[test]
    fn package_theme_without_primary_keeps_accent_buttons() {
        let mut theme = package().manifest.themes.remove(0);
        theme.palette.primary = None;
        let rendered = package_theme("org.mono.startup-screen", "", &theme);
        assert_eq!(rendered.variables["--smw-button-primary"], "#FF7500");
    }

    #[test]
    fn package_backdrop_only_accepts_a_known_preset() {
        let mut manifest: Value = example();
        manifest["themes"][0]["backdrop"] = json!("url(https://invalid.example/bg)");
        assert!(manifest::parse(&serde_json::to_vec(&manifest).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).is_err());
        manifest["themes"][0]["backdrop"] = json!("startupLight");
        let parsed = manifest::parse(&serde_json::to_vec(&manifest).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).unwrap();
        let rendered = package_theme(&parsed.id, "", &parsed.themes[0]);
        assert_eq!(rendered.variables["--smw-shell-backdrop"], "startupLight");
        assert_eq!(rendered.variables["--smw-region-player-bg"], "#DCDAD6");
        manifest["themes"][0].as_object_mut().unwrap().remove("backdrop");
        let parsed = manifest::parse(&serde_json::to_vec(&manifest).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).unwrap();
        assert!(!package_theme(&parsed.id, "", &parsed.themes[0]).variables.contains_key("--smw-shell-backdrop"));
    }

    #[test]
    fn package_theme_regions_accept_only_named_literal_colors() {
        let mut manifest: Value = example();
        let parse = |manifest: &Value|
            manifest::parse(&serde_json::to_vec(manifest).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION"));
        manifest["themes"][0]["regionBackgrounds"] = json!({});
        let parsed = parse(&manifest).unwrap();
        let rendered = package_theme(&parsed.id, "", &parsed.themes[0]);
        assert_eq!(rendered.variables["--smw-shell-shared-background"], "1");
        assert!(!rendered.variables.contains_key("--smw-region-player-bg"));
        manifest["themes"][0]["regionBackgrounds"] = json!({"menu":"#BFC0C1","content":"#D3D4D5"});
        let parsed = parse(&manifest).unwrap();
        let rendered = package_theme(&parsed.id, "", &parsed.themes[0]);
        assert_eq!(rendered.variables["--smw-region-menu-bg"], "#BFC0C1");
        assert_eq!(rendered.variables["--smw-region-content-bg"], "#D3D4D5");
        manifest["themes"][0]["regionBackgrounds"]["menu"] = json!("url(https://invalid.example/bg)");
        assert!(parse(&manifest).is_err());
        manifest["themes"][0]["regionBackgrounds"] = json!({"unexpected":"#FFFFFF"});
        assert!(parse(&manifest).is_err());
    }

    #[test]
    fn package_artwork_uses_revision_bound_resources_and_rejects_external_paths() {
        let mut manifest: Value = example();
        let item = &mut manifest["themes"][0];
        item["artwork"] = json!({"background":"whale-loop.webp","preview":"whale-frame.webp"});
        let parsed = manifest::parse(&serde_json::to_vec(&manifest).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).unwrap();
        let revision = "a".repeat(64);
        let theme = package_theme(&parsed.id, &revision, &parsed.themes[0]);
        let address = theme.background.unwrap();
        assert!(address.ends_with(&format!("/theme-artwork/{}/warm-orange/{revision}/background", parsed.id)));
        assert!(theme.preview.unwrap().ends_with("/preview"));
        assert_eq!(theme.variables["--smw-shell-package-artwork"], "1");
        for bad in ["https://invalid.example/clip.webp", "../clip.webp", "unsafe.svg"] {
            manifest["themes"][0]["artwork"]["background"] = json!(bad);
            assert!(manifest::parse(&serde_json::to_vec(&manifest).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).is_err());
        }
    }

    #[test]
    fn package_video_is_revision_bound_and_archive_local() {
        use crate::plugin_host::package::theme_video_mime;
        let mut manifest: Value = example();
        manifest["themes"][0]["artwork"] = json!({
            "background":"whale-loop.webp","preview":"whale-frame.webp","video":"wallpaper.mp4"
        });
        let parse = |m: &Value| manifest::parse(&serde_json::to_vec(m).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION"));
        let parsed = parse(&manifest).unwrap();
        let revision = "1".repeat(64);
        let rendered = package_theme(&parsed.id, &revision, &parsed.themes[0]);
        assert!(rendered.variables["--smw-shell-package-video"].ends_with(&format!("/{revision}/video")));
        for bad in ["https://invalid.example/video.mp4","../video.mp4","script.js","wallpaper.svg"] {
            manifest["themes"][0]["artwork"]["video"] = json!(bad);
            assert!(parse(&manifest).is_err());
        }
        assert_eq!(theme_video_mime("wallpaper.mp4", b"\0\0\0\x18ftypisom").unwrap(), "video/mp4");
        assert_eq!(theme_video_mime("wallpaper.webm", b"\x1a\x45\xdf\xa3").unwrap(), "video/webm");
        assert!(theme_video_mime("wallpaper.mp4", b"<html>").is_err());
    }

    #[test]
    fn package_theme_values_are_literal_colors_only() {
        let mut manifest: Value = example();
        manifest["themes"][0]["palette"]["primary"] = json!("url(https://invalid.example/color)");
        assert!(manifest::parse(&serde_json::to_vec(&manifest).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).is_err());
    }
}
