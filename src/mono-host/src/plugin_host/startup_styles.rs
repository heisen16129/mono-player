//! Appearance preferences for startup.page, independent of the main theme.
use super::{manifest, repository, storage::application::store};
use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Result};
use serde::Serialize;
use serde_json::Value;
use crate::context::HostContext as AppHandle;

// Existing settings from versions that still offered automatic selection.
const LEGACY_AUTO: &str = "auto";
const KEY: &str = "mono-player-startup-style";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Style {
    id: String,
    title: String,
    builtin: bool,
    client: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    preview_url: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    selected_id: String,
    default_id: String,
    styles: Vec<Style>,
}

fn unavailable(error: impl std::fmt::Display) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, error.to_string())
}

pub(super) fn selected(app: &AppHandle) -> Option<String> {
    store::read_value(app, KEY).ok().flatten()
        .and_then(|value| value.as_str().filter(|id| *id != LEGACY_AUTO && manifest::valid_name(id)).map(str::to_owned))
}

fn startup_slot(manifest: &crate::models::plugin_host::Manifest) -> Option<&crate::models::plugin_host::PackageSlotContribution> {
    use crate::models::plugin_host::{PackageSlotKind, PackageSlotView, Runtime};
    manifest.modules.iter().filter(|module| module.runtime == Runtime::Client)
        .flat_map(|module| &module.ui_slots)
        .filter(|slot| slot.slot == "startup.page" && slot.kind == PackageSlotKind::Single && slot.view == PackageSlotView::Page)
        .min_by_key(|slot| slot.order.unwrap_or(100))
}

fn eligible(item: &repository::Package) -> bool {
    item.desired == DesiredState::Enabled && item.data_version == item.manifest.data_version
        && (item.trust == manifest::Trust::Builtin || item.grants.iter().any(|permission| permission == super::trusted_ui::EXECUTE))
        && startup_slot(&item.manifest).is_some()
}

fn select_styles(mut entries: Vec<(i32,Style)>, requested: Option<String>) -> Snapshot {
    entries.sort_by(|a,b| (a.0,&a.1.id).cmp(&(b.0,&b.1.id)));
    let styles: Vec<_> = entries.into_iter().map(|(_,style)|style).collect();
    let default_id = styles.first().map(|item|item.id.clone()).unwrap_or_default();
    let selected_id = requested.filter(|id|styles.iter().any(|item|&item.id==id)).unwrap_or_else(||default_id.clone());
    Snapshot { selected_id, default_id, styles }
}

fn snapshot(db: &super::storage::domain::Domains, requested: Option<String>) -> Result<Snapshot> {
    use super::{requests::Deadline, storage::{domain::package_catalog, sqlite::Control}};
    let control = Control::new(Deadline::after(std::time::Duration::from_secs(5)));
    let packages = package_catalog::list(db, &control)?;
    let mut entries = Vec::new();
    // Compiled providers can be discovered before the first Client bootstrap.
    // The stored disabled choice is respected; metadata comes from the current build.
    for manifest in super::builtins::catalog(super::builtins::BuiltinScope::Application)? {
        let Some(slot)=startup_slot(&manifest) else {continue;};
        if packages.iter().any(|item|item.manifest.id==manifest.id && (item.desired!=DesiredState::Enabled || item.trust!=manifest::Trust::Builtin)){continue;}
        entries.push((slot.order.unwrap_or(100),Style{id:manifest.id.clone(),title:slot.label.clone(),builtin:true,client:true,preview_url:None}));
    }
    for item in packages.into_iter().filter(|item|item.trust!=manifest::Trust::Builtin && eligible(item)) {
        let slot=startup_slot(&item.manifest).expect("eligible startup contribution");
        entries.push((slot.order.unwrap_or(100), Style {
            preview_url: Some(preview_url(&item.manifest.id, &item.revision)),
            client: true, id:item.manifest.id.clone(), title:slot.label.clone(), builtin:false,
        }));
    }
    Ok(select_styles(entries,requested))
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

pub(super) fn cycle(app: &AppHandle, random: bool) -> Result<Value> {
    let host = app.state::<super::commands::HostState>();
    let db = host.domains.as_ref().ok_or_else(|| unavailable("Startup catalog unavailable"))?;
    let mut current = snapshot(db, None)?;
    store::update_values(app, |values| {
        let styles = &current.styles;
        if styles.is_empty() { return Ok(()); }
        let selected = values.get(KEY).and_then(Value::as_str).unwrap_or(&current.selected_id);
        let index = match styles.iter().position(|style| style.id == selected) {
            Some(index) if styles.len() > 1 => {
                let offset = if random {
                    1 + (uuid::Uuid::new_v4().as_u128() % (styles.len() - 1) as u128) as usize
                } else { 1 };
                (index + offset) % styles.len()
            }
            _ => 0,
        };
        current.selected_id.clone_from(&styles[index].id);
        values.insert(KEY.into(), Value::String(current.selected_id.clone()));
        Ok(())
    }).map_err(unavailable)?;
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
    if stored.revision != revision || (stored.trust==manifest::Trust::Builtin || !eligible(&stored)) { return Err(404); }
    let mut package = super::archive::load_with_trust(root, plugin, revision, stored.trust).map_err(|_| 404u16)?;
    if package.manifest != stored.manifest { return Err(404); }
    let bytes = package.files.remove(PREVIEW_FILE).ok_or(404u16)?;
    if !valid_preview(&bytes) { return Err(415); }
    Ok(bytes)
}


#[cfg(test)]
mod tests {
    use super::*;
    fn style(id:&str)->Style{Style{id:id.into(),title:id.into(),builtin:false,client:true,preview_url:None}}
    #[test]
    fn default_and_saved_selection_follow_declared_order_not_builtin_id(){
        let snapshot=select_styles(vec![(20,style("org.fixture.second")),(-10,style("org.fixture.first"))],None);
        assert_eq!(snapshot.default_id,"org.fixture.first");
        assert_eq!(snapshot.selected_id,"org.fixture.first");
        let snapshot=select_styles(vec![(20,style("org.fixture.second")),(-10,style("org.fixture.first"))],Some("org.fixture.second".into()));
        assert_eq!(snapshot.selected_id,"org.fixture.second");
        assert_eq!(select_styles(vec![(20,style("org.fixture.second"))],Some("removed".into())).selected_id,"org.fixture.second");
        assert_eq!(select_styles(vec![],None).selected_id,"");
    }
}
