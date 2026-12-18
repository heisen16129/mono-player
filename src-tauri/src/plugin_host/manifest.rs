use crate::models::plugin_host::{ErrorCode, HostError, Manifest, Result, Runtime, PackageSlotKind, PackageSlotView, API_VERSION};
use std::collections::HashSet;
use base64::{engine::general_purpose::STANDARD, Engine};

#[derive(Debug,Clone, Copy, PartialEq, Eq,serde::Serialize)]
#[serde(rename_all="kebab-case")]
pub(crate) enum Trust {
    Builtin,
    TrustedExternal,
    Untrusted,
}

pub(crate) fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && name.split('.').all(|part| {
            !part.is_empty()
                && part.as_bytes()[0].is_ascii_alphanumeric()
                && part
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        })
}

pub(crate) fn valid_path(path: &str) -> bool {
    !path.is_empty()
        && path.len() <= 512
        && !path.contains(['\\', ':', '\0', '%', '?', '#', '<', '>', '"', '|', '*'])
        && !path.chars().any(char::is_control)
        && path.split('/').all(|part| {
            !part.is_empty()
                && part != "."
                && part != ".."
                && !part.ends_with(['.', ' '])
                && !reserved_windows_name(part)
        })
}

fn reserved_windows_name(part: &str) -> bool {
    let stem = part
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end_matches(' ')
        .to_ascii_uppercase();
    matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|suffix| {
            matches!(
                suffix,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    })
}

pub(crate) fn parse(bytes: &[u8], trust: Trust, host_version: &str) -> Result<Manifest> {
    if bytes.len() > 256 * 1024 {
        return Err(HostError::invalid("Manifest exceeds size limit"));
    }
    let manifest: Manifest = serde_json::from_slice(bytes)
        .map_err(|_| HostError::invalid("Invalid manifest structure"))?;
    validate(&manifest, trust, host_version)?;
    Ok(manifest)
}

pub(crate) fn validate(manifest: &Manifest, trust: Trust, host_version: &str) -> Result<()> {
    if manifest.author.as_ref().is_some_and(|author|
        author.trim().is_empty() || author.chars().count() > 128 || author.chars().any(char::is_control)) {
        return Err(HostError::invalid("Invalid plugin author"));
    }
    if manifest.description.as_ref().is_some_and(|description|
        description.trim().is_empty() || description.chars().count() > 160 || description.chars().any(char::is_control)) {
        return Err(HostError::invalid("Invalid plugin description"));
    }
    if manifest.icon_webp.as_ref().is_some_and(|encoded| encoded.len() > 12_000
        || !STANDARD.decode(encoded).is_ok_and(|bytes| bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"))) {
        return Err(HostError::invalid("Invalid plugin icon"));
    }
    if let Some(pack) = &manifest.language_pack {
        if pack.locale.is_empty() || pack.locale.len() > 64 || pack.locale == "system"
            || !pack.locale.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
            || pack.name.trim().is_empty() || pack.name.len() > 128
            || pack.messages.is_empty()
            || serde_json::to_vec(pack).map_or(true, |bytes| bytes.len() > 512 * 1024) {
            return Err(HostError::invalid("Invalid language pack"));
        }
    }
    if manifest.schema_version != 1 || manifest.api_version != API_VERSION {
        return Err(HostError::new(
            ErrorCode::Unsupported,
            "Rebuild plugin for the current host API",
        ));
    }
    if !valid_name(&manifest.id)
        || !valid_path(&manifest.id)
        || !manifest.id.contains('.')
        || manifest.name.trim().is_empty()
        || manifest.name.len() > 128
        || manifest.data_version == 0
    {
        return Err(HostError::invalid(
            "Invalid plugin identity or data version",
        ));
    }
    if trust != Trust::Builtin && manifest.id.starts_with("mono.") {
        return Err(HostError::new(
            ErrorCode::PermissionDenied,
            "Reserved plugin namespace",
        ));
    }
    let version = |value: &str| {
        if value.len() > 128 {
            return Err(HostError::invalid("Version exceeds size limit"));
        }
        semver::Version::parse(value).map_err(|_| HostError::invalid("Invalid semantic version"))
    };
    if manifest.themes.len() > 8 {
        return Err(HostError::invalid("Too many package themes"));
    }
    let mut theme_ids = HashSet::new();
    for theme in &manifest.themes {
        if theme.artwork.as_ref().is_some_and(|art| {
            [&art.background, &art.preview].into_iter().any(|path| {
                !valid_path(path) || !matches!(path.rsplit('.').next(), Some("webp" | "png" | "jpg" | "jpeg"))
            }) || art.video.as_ref().is_some_and(|path| {
                !valid_path(path) || !matches!(path.rsplit('.').next(), Some("mp4" | "webm"))
            })
        }) {
            return Err(HostError::invalid("Package theme artwork must use archive-local raster images or an MP4/WebM video"));
        }
        let p = &theme.palette;
        let colors = [&p.background, &p.surface, &p.text, &p.muted, &p.accent, &p.border, &p.selected]
            .into_iter()
            .chain(p.primary.iter())
            .chain(theme.region_backgrounds.iter().flat_map(|regions| regions.colors()).filter_map(|(_, color)| color));
        if !valid_name(&theme.id) || theme.id.contains('.') || theme.id.len() > 48 || !theme_ids.insert(&theme.id)
            || theme.name.trim().is_empty() || theme.name.len() > 128
            || theme.author.trim().is_empty() || theme.author.len() > 128
            || theme.name.chars().any(char::is_control) || theme.author.chars().any(char::is_control)
            || colors.into_iter().any(|color|
                color.len() != 7 || !color.starts_with('#') || !color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit))
        {
            return Err(HostError::invalid("Invalid package theme; use a unique ID and six-digit hex colors"));
        }
    }
    version(&manifest.version)?;
    if version(host_version)? < version(&manifest.min_host_version)? {
        return Err(HostError::new(
            ErrorCode::Unsupported,
            "Host version is too old",
        ));
    }
    if manifest.modules.is_empty()
        || manifest.modules.len() > 32
        || manifest.permissions.len() > 128
    {
        return Err(HostError::invalid("Invalid module or permission count"));
    }
    let mut permissions = HashSet::new();
    for permission in &manifest.permissions {
        if !valid_name(permission) || !permissions.insert(permission) {
            return Err(HostError::invalid("Invalid or duplicate permission"));
        }
    }
    if let Some(schema) = &manifest.config_schema { super::configuration::validate_schema(schema)?; }
    if manifest.config_schema.is_none() && manifest.permissions.iter().any(|permission| matches!(permission.as_str(),"config.read" | "config.write")) {
        return Err(HostError::invalid("Configuration permissions require a configuration schema"));
    }
    let mut modules = HashSet::new();
    let mut services = HashSet::new();
    for module in &manifest.modules {
        if module.runtime != Runtime::HostJs && !module.source_contracts.is_empty() {
            return Err(HostError::invalid("Source contracts require a Host JS module"));
        }
        if module.private_services.len() > module.provides.len() {
            return Err(HostError::invalid("Invalid private service declarations"));
        }
        for (service, consumers) in &module.private_services {
            let unique_consumers: HashSet<_> = consumers.iter().collect();
            if !service.starts_with(&format!("{}.", manifest.id))
                || !module.provides.iter().any(|export| &export.service_id == service)
                || consumers.is_empty() || unique_consumers.len() != consumers.len()
                || consumers.iter().any(|consumer| !manifest.modules.iter().any(|candidate|
                    &candidate.id == consumer && candidate.requires.iter().any(|dependency| &dependency.service_id == service)))
            {
                return Err(HostError::invalid("Invalid private service scope"));
            }
        }
        if let Some(connection) = &module.loopback_connection {
            if module.runtime != Runtime::IsolatedWeb || connection.port < 1024
                || ![LOOPBACK_CONNECT, "services.call"].iter().all(|permission| manifest.permissions.iter().any(|declared| declared == permission))
                || !module.requires.iter().any(|dependency| dependency.service_id == connection.service_id && !dependency.optional)
                || !manifest.modules.iter().any(|provider| provider.runtime == Runtime::Node
                    && provider.private_services.get(&connection.service_id)
                        .is_some_and(|consumers| consumers.contains(&module.id)))
            {
                return Err(HostError::invalid("Loopback connections require a same-package private Node service and explicit permission"));
            }
        }
        if let Some(presentation) = &module.lyrics_presentation {
            if module.lyrics_renderer != Some(true)
                || presentation.thumbnail_accent.as_ref().is_some_and(|color|
                    color.len() != 7 || !color.starts_with('#') || !color.bytes().skip(1).all(|b| b.is_ascii_hexdigit()))
                || presentation.animation_fields.as_ref().is_some_and(|fields| {
                    let mut keys = HashSet::new();
                    fields.len() > 96 || fields.iter().any(|key| !keys.insert(key)
                        || !manifest.config_schema.as_ref().is_some_and(|schema| schema.fields.contains_key(key)))
                })
            {
                return Err(HostError::invalid("Invalid lyrics presentation declaration"));
            }
        }
        if module.desktop_wallpaper == Some(true)
            && (module.runtime != Runtime::IsolatedWeb || manifest.modules.len() != 1
                || !module.entry.to_ascii_lowercase().ends_with(".html")
                || !["desktop.wallpaper.open", "desktop.presentation.read", "services.call"].iter()
                    .all(|permission| manifest.permissions.iter().any(|item| item == permission)))
        {
            return Err(HostError::invalid("Invalid desktop wallpaper module"));
        }
        let mut style_ids = HashSet::new();
        let mut style_variants = HashSet::new();
        let mut storage_keys = HashSet::new();
        if module.lyrics_styles.len() > 32 || (!module.lyrics_styles.is_empty() && module.lyrics_renderer != Some(true)) {
            return Err(HostError::invalid("Invalid lyrics style declarations"));
        }
        for style in &module.lyrics_styles {
            if !valid_name(&style.id) || (style.id != manifest.id && !style.id.starts_with(&format!("{}.", manifest.id)))
                || !style_ids.insert(&style.id) || !style_variants.insert(style.variant)
                || !storage_keys.insert(&style.storage_key) || style.variant >= 32
                || style.name.trim().is_empty() || style.name.chars().count() > 128
                || style.thumbnail_webp.as_ref().is_some_and(|encoded| encoded.len() > 24_000
                    || !STANDARD.decode(encoded).is_ok_and(|bytes| bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP")))
                || style.fields.len() > 96 || style.private_fields.len() > 16
                || !manifest.config_schema.as_ref().and_then(|schema| schema.fields.get(&style.storage_key))
                    .is_some_and(|field| matches!(field, crate::models::plugin_host::config::ConfigField::String { options: None, .. }))
            {
                return Err(HostError::invalid("Invalid lyrics style declaration"));
            }
            let mut field_keys = HashSet::new();
            let valid_field_key = |key: &str| !key.is_empty() && key.len() <= 64 && key.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == 95);
            for field in &style.fields {
                let key = field["key"].as_str().filter(|key| valid_field_key(key));
                let label = field["label"].as_str().filter(|label| !label.trim().is_empty() && label.chars().count() <= 128);
                let default = &field["defaultValue"];
                let valid_type = match field["type"].as_str() {
                    Some("switch") => default.is_boolean(),
                    Some("number" | "range") => default.is_number(),
                    Some("text" | "select" | "radio" | "color") => default.is_string(),
                    _ => false,
                };
                let valid_placement = field.get("placement").is_none_or(|value| value.as_str() == Some("background"));
                let valid_condition = field.get("visibleWhen").is_none_or(|condition| {
                    condition["key"].as_str().is_some_and(|controller| Some(controller) != key
                        && style.fields.iter().any(|candidate| {
                            if candidate["key"].as_str() != Some(controller) { return false; }
                            let expected = &condition["equals"];
                            match candidate["type"].as_str() {
                                Some("switch") => expected.is_boolean(),
                                Some("select" | "radio") => expected.is_string()
                                    && candidate["options"].as_array().is_some_and(|options|
                                        options.iter().any(|option| &option["value"] == expected)),
                                _ => false,
                            }
                        }))
                });
                if !valid_type || !valid_placement || !valid_condition || label.is_none() || !key.is_some_and(|key| field_keys.insert(key)) {
                    return Err(HostError::invalid("Invalid lyrics style field"));
                }
            }
            let mut image_keys = HashSet::new();
            for control in &style.image_controls {
                let valid_label = |label: &str| !label.trim().is_empty() && label.chars().count() <= 128;
                let valid_source = control.source.as_ref().is_none_or(|source| style.fields.iter().any(|field| {
                    field["key"].as_str() == Some(&source.key)
                        && source.custom != source.fallback
                        && field["options"].as_array().is_some_and(|options| {
                            [&source.custom, &source.fallback].iter().all(|value|
                                options.iter().any(|option| option["value"].as_str() == Some(value.as_str())))
                        })
                }));
                if style.image_controls.len() > 8 || control.storage_key == style.storage_key
                    || !image_keys.insert((&control.storage_key, &control.kind))
                    || !valid_label(&control.group) || !valid_label(&control.label)
                    || control.kind.as_deref().is_some_and(|kind| !valid_field_key(kind))
                    || control.preview_slots.is_some_and(|slots| !(1..=16).contains(&slots))
                    || !valid_source
                    || control.enabled_by.as_ref().is_some_and(|key| !style.fields.iter().any(|field|
                        field["key"].as_str() == Some(key) && field["defaultValue"].is_boolean()))
                    || !manifest.config_schema.as_ref().and_then(|schema| schema.fields.get(&control.storage_key))
                        .is_some_and(|field| matches!(field, crate::models::plugin_host::config::ConfigField::String { options: None, .. }))
                {
                    return Err(HostError::invalid("Invalid lyrics image control"));
                }
            }
            if style.deferred_fields.iter().any(|key| !field_keys.contains(key.as_str()))
                || style.private_fields.iter().any(|key| !valid_field_key(key) || !field_keys.insert(key))
            {
                return Err(HostError::invalid("Invalid lyrics style field binding"));
            }
        }
        let mut slot_ids = HashSet::new();
        let mut default_background_styles = HashSet::new();
        if module.ui_slots.len() > 64 {
            return Err(HostError::invalid("Too many UI slot contributions"));
        }
        for slot in &module.ui_slots {
            if !valid_name(&slot.id) || !valid_name(&slot.slot) || !slot_ids.insert(&slot.id)
                || slot.label.trim().is_empty() || slot.label.chars().count() > 128
                || slot.key.as_deref().is_some_and(|key| !valid_name(key))
                || (slot.key.is_some() && slot.kind != PackageSlotKind::Keyed)
                || slot.fields.as_ref().is_some_and(|fields| fields.len() > 32
                    || (slot.renderer_ids.is_none() && fields.iter().any(|key| !manifest.config_schema.as_ref().is_some_and(|schema| schema.fields.contains_key(key)))))
                || slot.renderer_ids.as_ref().is_some_and(|ids| ids.is_empty() || ids.len() > 32
                    || module.lyrics_renderer != Some(true)
                    || ids.iter().any(|id| !valid_name(id) || !id.starts_with(&format!("{}.", manifest.id))))
                || slot.renderer_thumbnails.as_ref().is_some_and(|thumbnails| {
                    slot.view != PackageSlotView::DefaultBackground || thumbnails.len() > 32
                        || thumbnails.values().map(String::len).sum::<usize>() > 200_000
                        || thumbnails.iter().any(|(id, encoded)| {
                            !slot.renderer_ids.as_ref().is_some_and(|ids| ids.contains(id))
                                || encoded.len() > 24_000
                                || !STANDARD.decode(encoded).is_ok_and(|bytes|
                                    bytes.starts_with(&[0xff, 0xd8, 0xff]) && bytes.ends_with(&[0xff, 0xd9]))
                        })
                })
                || (slot.settings_card == Some(true) && (!slot.slot.starts_with("settings.")
                    || !matches!(slot.view, PackageSlotView::Page | PackageSlotView::Config)
                    || slot.renderer_ids.is_some()))
                || (slot.config_key.is_some() && slot.view != PackageSlotView::DefaultBackground)
                || (slot.view == PackageSlotView::DefaultBackground
                    && (slot.slot != "settings.lyrics.background.types.rows" || slot.kind != PackageSlotKind::List
                        || !slot.config_key.as_ref().is_some_and(|key| slot.renderer_ids.as_ref().is_some_and(|ids|
                            ids.iter().all(|id| default_background_styles.insert(id)
                                && module.lyrics_styles.iter().any(|style| &style.id == id && style.private_fields.contains(key)))))))
                || (slot.view == PackageSlotView::Config && (slot.fields.as_ref().is_none_or(Vec::is_empty)
                    || !manifest.permissions.iter().any(|p| p == "config.read")))
                || slot.icon.as_deref().is_some_and(|icon| {
                    !((slot.view == PackageSlotView::PageDialog && matches!(icon, "speaker" | "plug"))
                      || (slot.slot == "mono.navigation-menu" && slot.kind == PackageSlotKind::List
                          && slot.view == PackageSlotView::Page && matches!(icon, "audio-lines" | "plug")))
                })
                || (slot.requires_background == Some(true) && !manifest.modules.iter().any(|module| module.runtime == Runtime::Node))
                || (slot.slot == "startup.page" && (slot.kind != PackageSlotKind::Single
                    || slot.view != PackageSlotView::Page || slot.requires_background == Some(true)))
                || (matches!(slot.view, PackageSlotView::Page | PackageSlotView::PageDialog) && (module.runtime != Runtime::IsolatedWeb
                    || manifest.modules.iter().filter(|module| module.runtime == Runtime::IsolatedWeb).count() != 1))
            {
                return Err(HostError::invalid("Invalid UI slot contribution"));
            }
        }

        if module.service_mode.is_some() && (module.runtime != Runtime::Node || module.provides.is_empty()) {
            return Err(HostError::invalid("Generic services require a Node provider module"));
        }
        if !valid_name(&module.id)
            || !modules.insert(&module.id)
            || !valid_path(&module.entry)
            || module.requires.len() > 128
            || module.provides.len() > 128
        {
            return Err(HostError::invalid("Invalid module declaration"));
        }
        match module.runtime {
            Runtime::Rust if trust != Trust::Builtin => {
                return Err(HostError::new(ErrorCode::PermissionDenied, "Rust modules must be compiled into the host"))
            }
            Runtime::TrustedWeb if trust == Trust::Untrusted || (trust == Trust::TrustedExternal && !manifest.permissions.iter().any(|permission|permission=="runtime.ui.execute")) => {
                return Err(HostError::new(
                    ErrorCode::PermissionDenied,
                    "Main context requires host-reviewed trust and an explicit UI execution declaration",
                ))
            }
            Runtime::HostJs if !supports_host_js(manifest) => {
                return Err(HostError::invalid("Unsupported host-js plugin declaration"));
            },
            Runtime::Node if !manifest.permissions.iter().any(|permission|permission=="runtime.node.execute") => {
                return Err(HostError::invalid("Node modules must declare runtime.node.execute"));
            }
            _ => {}
        }
        if module.lyrics_renderer == Some(true)
            && (manifest.modules.len() != 1 || module.runtime != Runtime::IsolatedWeb || module.desktop_card.is_some()
                || ![".html", ".htm"].iter().any(|ext| module.entry.to_ascii_lowercase().ends_with(ext))
                || !["playback.read", "lyrics.read"].iter().all(|permission| manifest.permissions.iter().any(|p| p == permission))) {
            return Err(HostError::invalid("Lyrics renderers require an isolated HTML page and lyrics playback permissions"));
        }
        if module.lyrics_background == Some(true)
            && (manifest.modules.len() != 1 || module.runtime != Runtime::IsolatedWeb
                || module.desktop_card.is_some() || module.lyrics_renderer == Some(true)
                || ![".html", ".htm"].iter().any(|ext| module.entry.to_ascii_lowercase().ends_with(ext))
                || !manifest.permissions.iter().any(|p| p == "playback.read")) {
            return Err(HostError::invalid("Lyrics backgrounds require an isolated HTML page and playback.read"));
        }
        if let Some(card) = &module.desktop_card {
            if manifest.modules.len() != 1 || module.runtime != Runtime::IsolatedWeb
                || card.name.trim().is_empty() || card.name.len() > 128
                || !(200..=1200).contains(&card.width) || !(100..=1200).contains(&card.height)
                || !manifest.permissions.iter().any(|p|p=="playback.read")
                || !manifest.permissions.iter().any(|p|p=="lyrics.read")
                || !manifest.permissions.iter().any(|p|p=="services.call")
                || !module.requires.iter().any(|r|r.service_id=="mono.desktop-card" && !r.optional) {
                return Err(HostError::invalid("Invalid desktop card contribution"));
            }
        }
        let mut requirements = HashSet::new();
        for requirement in &module.requires {
            if !valid_name(&requirement.service_id)
                || !requirements.insert(&requirement.service_id)
                || requirement.version.len() > 128
                || semver::VersionReq::parse(&requirement.version).is_err()
            {
                return Err(HostError::invalid("Invalid service dependency"));
            }
        }
        for service in &module.provides {
            if !valid_name(&service.service_id)
                || !services.insert(&service.service_id)
                || (trust != Trust::Builtin
                    && !service.service_id.starts_with(&format!("{}.", manifest.id)))
            {
                return Err(HostError::invalid("Invalid or unowned service export"));
            }
            version(&service.version)?;
        }
    }
    Ok(())
}



pub(crate) const LOOPBACK_CONNECT: &str = "runtime.page.loopback";

pub(crate) const EXECUTE: &str = "runtime.host-js.execute";
pub(crate) fn supports_host_js(manifest: &Manifest) -> bool {
    manifest.permissions.iter().any(|permission| permission == EXECUTE)
        && matches!(manifest.modules.as_slice(), [module] if module.runtime == Runtime::HostJs
            && module.entry.ends_with(".mjs") && module.requires.is_empty()
            && !module.provides.is_empty() && module.provides.len() == module.source_contracts.len()
            && module.provides.iter().all(|export| {
                let expected = match module.source_contracts.get(&export.service_id).map(String::as_str) {
                    Some("music") => "3.0.0",
                    Some("lyrics" | "lyrics-companion" | "covers") => "1.0.0",
                    _ => return false,
                };
                export.version == expected
            }))
}












































#[cfg(test)]
mod experimental_metadata_tests {
    use super::*;
    use serde_json::{json, Value};

    #[test]
    fn experimental_is_optional_metadata_for_builtin_and_external_plugins() {
        for (id, trust) in [("mono.experimental-test", Trust::Builtin), ("org.test.experimental", Trust::Untrusted)] {
            let mut input = json!({
                "schemaVersion": 1, "apiVersion": API_VERSION, "id": id, "name": "Test",
                "version": "1.0.0", "minHostVersion": "0.1.0", "dataVersion": 1, "permissions": [],
                "modules": [{"id": "page", "runtime": "isolated-web", "entry": "index.html", "required": true}]
            });
            let read = |value: &Value| parse(&serde_json::to_vec(value).unwrap(), trust, "0.1.5");
            assert_eq!(read(&input).unwrap().experimental, None);
            for value in [true, false] {
                input["experimental"] = json!(value);
                let parsed = read(&input).unwrap();
                assert_eq!(parsed.experimental, Some(value));
                assert_eq!(serde_json::to_value(parsed).unwrap()["experimental"], json!(value));
            }
            input["experimental"] = json!("true");
            assert!(read(&input).is_err());
        }
    }
}
