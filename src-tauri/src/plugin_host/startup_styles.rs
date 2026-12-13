//! Appearance preferences for startup.page, independent of the main theme.
use super::{manifest, pages, repository, storage::application::store};
use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Result};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};

pub(super) const BUILTIN: &str = "mono.startup-ui";
// Existing settings from versions that still offered automatic selection.
const LEGACY_AUTO: &str = "auto";
const KEY: &str = "mono-player-startup-style";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Style {
    id: String,
    title: String,
    builtin: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    preview_url: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    selected_id: String,
    styles: Vec<Style>,
}

fn unavailable(error: impl std::fmt::Display) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, error.to_string())
}

pub(super) fn selected(app: &AppHandle) -> Option<String> {
    store::read_value(app, KEY).ok().flatten()
        .and_then(|value| value.as_str().filter(|id| *id != LEGACY_AUTO && manifest::valid_name(id)).map(str::to_owned))
}

fn snapshot(db: &super::storage::domain::Domains, requested: Option<String>) -> Result<Snapshot> {
    let mut styles = Vec::new();
    if repository::get(db, BUILTIN)?.is_none_or(|item| item.desired == DesiredState::Enabled
        && item.trust == manifest::Trust::Builtin)
    {
        styles.push(Style { id: BUILTIN.into(), title: "Mono default".into(), builtin: true, preview_url: None });
    }
    styles.extend(pages::startup_packages(db)?.into_iter().map(|item| Style {
        preview_url: Some(preview_url(&item.manifest.id, &item.revision)),
        id: item.manifest.id, title: item.manifest.name, builtin: false,
    }));
    let selected_id = match requested {
        Some(id) if styles.iter().any(|item| item.id == id) => id,
        _ if styles.iter().any(|item| item.id == BUILTIN) => BUILTIN.into(),
        _ => String::new(),
    };
    Ok(Snapshot { selected_id, styles })
}

pub(super) fn dispatch(app: &AppHandle, selection: Option<&str>) -> Result<Value> {
    let host = app.state::<super::commands::HostState>();
    let db = host.domains.as_ref().ok_or_else(|| unavailable("Startup catalog unavailable"))?;
    let mut current = snapshot(db, selected(app))?;
    if let Some(id) = selection {
        if !current.styles.iter().any(|item| item.id == id) {
            return Err(HostError::new(ErrorCode::NotFound, "Startup style is not available"));
        }
        store::update_values(app, |values| {
            values.insert(KEY.into(), Value::String(id.into()));
            Ok(())
        }).map_err(unavailable)?;
        current.selected_id = id.into();
    }
    serde_json::to_value(current).map_err(|_| HostError::invalid("Cannot encode startup styles"))
}

const PREVIEW_FILE: &str = "startup-preview.webp";
const MAX_PREVIEW_BYTES: usize = 256 * 1024;

fn preview_url(plugin: &str, revision: &str) -> String {
    #[cfg(any(target_os = "windows", target_os = "android"))]
    let origin = "http://mono-image.localhost";
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    let origin = "mono-image://localhost";
    format!("{origin}/startup-preview/{plugin}/{revision}")
}

fn valid_preview(bytes: &[u8]) -> bool {
    use image::{codecs::webp::WebPDecoder, ImageDecoder};
    if bytes.len() > MAX_PREVIEW_BYTES { return false; }
    let Ok(decoder) = WebPDecoder::new(std::io::Cursor::new(bytes)) else { return false; };
    let (width, height) = decoder.dimensions();
    (1..=800).contains(&width) && (1..=600).contains(&height) && !decoder.has_animation()
}

pub(super) fn preview(app: &AppHandle, plugin: &str, revision: &str) -> std::result::Result<Vec<u8>, u16> {
    if !manifest::valid_name(plugin) || revision.len() != 64 || !revision.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(404);
    }
    let host = app.try_state::<super::commands::HostState>().ok_or(503u16)?;
    let db = host.domains.as_ref().ok_or(503u16)?;
    let root = host.packages_root.as_deref().ok_or(503u16)?;
    let stored = repository::get(db, plugin).map_err(|_| 503u16)?.ok_or(404u16)?;
    if stored.trust == manifest::Trust::Builtin || stored.desired != DesiredState::Enabled
        || stored.revision != revision || stored.data_version != stored.manifest.data_version
        || pages::startup_module(&stored.manifest).is_none()
    {
        return Err(404);
    }
    let mut package = super::archive::load(root, plugin, revision).map_err(|_| 404u16)?;
    if package.manifest != stored.manifest { return Err(404); }
    let bytes = package.files.remove(PREVIEW_FILE).ok_or(404u16)?;
    if !valid_preview(&bytes) { return Err(415); }
    Ok(bytes)
}

#[cfg(test)]
mod startup_preview_tests {
    use super::*;
    #[test]
    fn startup_preview_is_small_static_webp() {
        let encode = |width, height| {
            let mut bytes = Vec::new();
            image::codecs::webp::WebPEncoder::new_lossless(&mut bytes)
                .encode(&vec![0; width as usize * height as usize * 3], width, height, image::ExtendedColorType::Rgb8).unwrap();
            bytes
        };
        assert!(valid_preview(&encode(640, 360)));
        assert!(!valid_preview(&encode(801, 360)));
        assert!(!valid_preview(&vec![0; MAX_PREVIEW_BYTES + 1]));
        assert!(!valid_preview(b"not a webp"));
        assert!(preview_url("org.mono.example", &"1".repeat(64)).contains("/startup-preview/org.mono.example/"));
    }
}
