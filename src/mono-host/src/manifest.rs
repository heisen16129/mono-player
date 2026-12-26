pub const CLIENT_EXECUTE: &str = "runtime.ui.execute";
use crate::models::plugin_host::{ErrorCode, HostError, Manifest, Result, Runtime, PackageSlotKind, PackageSlotView, API_VERSION};
use std::collections::HashSet;
use base64::{engine::general_purpose::STANDARD, Engine};

pub use crate::identity::Trust;

pub use crate::identifiers::{valid_name, valid_path};

pub fn is_retired_html_manifest(value: &serde_json::Value) -> bool {
    let manifest = value.pointer("/mono/plugin").unwrap_or(value);
    manifest["modules"].as_array().is_some_and(|modules|
        modules.iter().any(|module| module["runtime"].as_str() == Some("isolated-web")))
}

fn structure_error(bytes: &[u8], standard: &str) -> HostError {
    if serde_json::from_slice::<serde_json::Value>(bytes).is_ok_and(|value| is_retired_html_manifest(&value)) {
        HostError::new(ErrorCode::Unsupported, "This HTML plugin runtime was removed; install a Client version of the package")
    } else { HostError::invalid(standard) }
}

pub fn parse(bytes: &[u8], trust: Trust, host_version: &str) -> Result<Manifest> {
    if bytes.len() > 256 * 1024 {
        return Err(HostError::invalid("Manifest exceeds size limit"));
    }
    if trust == Trust::Builtin && serde_json::from_slice::<serde_json::Value>(bytes).is_ok_and(|value| has_package_metadata(&value)) {
        return parse_package(bytes, trust, host_version);
    }
    let manifest: Manifest = serde_json::from_slice(bytes)
        .map_err(|_| structure_error(bytes, "Invalid manifest structure"))?;
    validate(&manifest, trust, host_version)?;
    Ok(manifest)
}

#[derive(serde::Deserialize)]
struct PluginPackage {
    name: String,
    version: Option<String>,
    exports: Option<serde_json::Value>,
    mono: PackageMetadata,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PackageMetadata {
    plugin: serde_json::Value,
    client: Option<ClientDependencies>,
    host: Option<HostDependencies>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ClientDependencies {
    inject: Vec<PackageRequirement>,
    #[serde(default)]
    host_requires: Vec<PackageRequirement>,
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct HostDependencies {
    requires: Option<Vec<PackageRequirement>>,
    modules: Option<std::collections::BTreeMap<String, Vec<PackageRequirement>>>,
}

#[derive(serde::Deserialize)]
#[serde(untagged)]
enum PackageRequirement {
    Id(String),
    Detail(PackageRequirementDetail),
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PackageRequirementDetail {
    service_id: String,
    #[serde(default = "any_version")]
    version: String,
    #[serde(default)]
    optional: bool,
    #[serde(default = "include_in_host")]
    host: bool,
}

fn any_version() -> String { "*".into() }
fn include_in_host() -> bool { true }

impl PackageRequirement {
    fn parts(self) -> PackageRequirementDetail {
        match self {
            Self::Id(service_id) => PackageRequirementDetail {
                service_id, version: any_version(), optional: false, host: true,
            },
            Self::Detail(detail) => detail,
        }
    }
}

fn lower_requirements(
    entries: impl IntoIterator<Item = (PackageRequirement, bool)>,
    scoped: bool, builtin: bool,
) -> Result<Vec<crate::models::plugin_host::ServiceRequirement>> {
    use crate::models::plugin_host::ServiceRequirement;
    let mut seen = HashSet::new();
    let mut result = Vec::new();
    for (entry, cordis) in entries {
        let PackageRequirementDetail { service_id, version, optional, host } = entry.parts();
        if !valid_name(&service_id) || semver::VersionReq::parse(&version).is_err()
            || !seen.insert(service_id.clone()) || seen.len() > 128
            || (!host && !(scoped && cordis && builtin))
            || (scoped && !builtin && cordis == optional) {
            return Err(HostError::invalid("Invalid or duplicate package dependency"));
        }
        if host { result.push(ServiceRequirement { service_id, version, optional }); }
    }
    Ok(result)
}

pub fn has_package_metadata(value: &serde_json::Value) -> bool {
    value.get("mono").and_then(|mono| mono.get("plugin")).is_some()
}

/// JavaScript package entries are resolved to verified archive-relative paths.
pub fn javascript_entry(path: &str) -> bool {
    valid_path(path) && matches!(path.rsplit('.').next(), Some("js" | "mjs"))
}
fn package_export(exports: &serde_json::Value, key: &str, builtin_client: bool) -> Result<String> {
    let export = exports.as_object().and_then(|value| value.get(key))
        .ok_or_else(|| HostError::invalid(format!("Missing package exports[{key}]")))?;
    let target = export.as_str().or_else(|| export.as_object().and_then(|value| value.get("default")).and_then(|value| value.as_str()))
        .ok_or_else(|| HostError::invalid(format!("Invalid package exports[{key}]: expected a path or default path")))?;
    let entry = target.strip_prefix("./").ok_or_else(|| HostError::invalid("Plugin exports must be package-relative paths"))?;
    if !javascript_entry(entry) && !(builtin_client && valid_path(entry) && matches!(entry.rsplit('.').next(), Some("ts" | "tsx"))) {
        return Err(HostError::invalid("Plugin exports must point to a JavaScript module"));
    }
    Ok(entry.to_owned())
}
fn lower_export_entries(plugin: &mut serde_json::Value, exports: &serde_json::Value, trust: Trust) -> Result<()> {
    let modules = plugin.get_mut("modules").and_then(|value| value.as_array_mut())
        .ok_or_else(|| HostError::invalid("Invalid package modules"))?;
    let mut claimed = HashSet::new();
    let mut paths = HashSet::new();
    for module in modules {
        let module = module.as_object_mut().ok_or_else(|| HostError::invalid("Invalid package module"))?;
        let runtime = module.get("runtime").and_then(|value| value.as_str()).unwrap_or("");
        let key = match runtime { "client" => "./client", "host-js" => ".", _ => continue };
        if module.contains_key("entry") { return Err(HostError::invalid("Declare a JavaScript module entry only through package exports")); }
        if !claimed.insert(key) { return Err(HostError::invalid("Package export identifies more than one module")); }
        let entry = package_export(exports, key, trust == Trust::Builtin && runtime == "client")?;
        if !paths.insert(entry.to_lowercase()) { return Err(HostError::invalid("Client and Host exports must identify different files")); }
        module.insert("entry".into(), serde_json::Value::String(entry));
    }
    Ok(())
}

/// Decode the authoring document into the same validated model used by the
/// catalogue. Trust always belongs to the caller, never to package.json.
pub fn parse_package(bytes: &[u8], trust: Trust, host_version: &str) -> Result<Manifest> {
    parse_package_metadata(bytes, trust, Some(host_version))
}

pub fn parse_package_metadata(bytes: &[u8], trust: Trust, host_version: Option<&str>) -> Result<Manifest> {
    if bytes.len() > 256 * 1024 {
        return Err(HostError::invalid("Package metadata exceeds size limit"));
    }
    let PluginPackage { name, version, exports, mono } = serde_json::from_slice(bytes)
        .map_err(|_| structure_error(bytes, "Invalid Mono package.json"))?;
    let PackageMetadata { mut plugin, client, host } = mono;
    // Stage one of the package migration: export-based packages have one source
    // of truth. Existing packages without exports remain loadable while only
    // the MiOT package is migrated.
    if let Some(exports) = exports.as_ref() { lower_export_entries(&mut plugin, exports, trust)?; }
    let mut plugin: Manifest = serde_json::from_value(plugin).map_err(|_| structure_error(bytes, "Invalid Mono package.json"))?;
    if name != plugin.id || version.as_ref().is_some_and(|version| version != &plugin.version) {
        return Err(HostError::invalid("Package name or version differs from Mono declaration"));
    }
    let client_count = plugin.modules.iter().filter(|module| module.runtime == Runtime::Client).count();
    if let Some(client) = client {
        if client_count != 1 { return Err(HostError::invalid("Client declaration requires one Client module")); }
        let module = plugin.modules.iter_mut().find(|module| module.runtime == Runtime::Client).unwrap();
        if !module.requires.is_empty() { return Err(HostError::invalid("Client dependencies must be defined only once")); }
        module.requires = lower_requirements(client.inject.into_iter().map(|spec| (spec, true))
            .chain(client.host_requires.into_iter().map(|spec| (spec, false))), true, trust == Trust::Builtin)?;
    } else if client_count > 0 {
        return Err(HostError::invalid("Missing mono.client dependency declaration"));
    }

    let hosts: Vec<_> = plugin.modules.iter_mut().filter(|module|
        matches!(module.runtime, Runtime::Rust | Runtime::HostJs)).collect();
    if let Some(host) = host {
        let mut declarations = match (host.requires, host.modules) {
            (Some(list), None) if hosts.len() == 1 => [(hosts[0].id.clone(), list)].into(),
            (None, Some(list)) if !hosts.is_empty() && hosts.len() == list.len() => list,
            _ => return Err(HostError::invalid("Host dependencies must cover exactly the Host modules")),
        };
        for module in hosts {
            let list = declarations.remove(&module.id).ok_or_else(|| HostError::invalid("Missing Host module dependencies"))?;
            if !module.requires.is_empty() { return Err(HostError::invalid("Host dependencies must be defined only once")); }
            module.requires = lower_requirements(list.into_iter().map(|spec| (spec, false)), false, false)?;
        }
    } else if !hosts.is_empty() {
        return Err(HostError::invalid("Missing mono.host dependency declaration"));
    }
    validate_metadata(&plugin, trust, host_version)?;
    Ok(plugin)
}

pub fn validate(manifest: &Manifest, trust: Trust, host_version: &str) -> Result<()> {
    validate_metadata(manifest, trust, Some(host_version))
}

fn validate_metadata(manifest: &Manifest, trust: Trust, host_version: Option<&str>) -> Result<()> {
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
    let min_host_version = version(&manifest.min_host_version)?;
    if let Some(host_version) = host_version {
        if version(host_version)? < min_host_version {
            return Err(HostError::new(
                ErrorCode::Unsupported,
                "Host version is too old",
            ));
        }
    }
    let data_only_language_pack = manifest.language_pack.is_some()
        && manifest.permissions.is_empty();
    if (manifest.modules.is_empty() && !data_only_language_pack)
        || manifest.modules.len() > 32
        || manifest.permissions.len() > 128
    {
        return Err(HostError::invalid("Invalid module or permission count"));
    }
    let mut permissions = HashSet::new();
    for permission in &manifest.permissions {
        if !valid_name(permission) || permission.starts_with("runtime.node.") || !permissions.insert(permission) {
            return Err(HostError::invalid("Invalid or duplicate permission"));
        }
    }
    if let Some(schema) = &manifest.config_schema { crate::config_schema::validate_schema(schema)?; }
    if manifest.config_schema.is_none() && manifest.permissions.iter().any(|permission| matches!(permission.as_str(),"config.read" | "config.write")) {
        return Err(HostError::invalid("Configuration permissions require a configuration schema"));
    }
    let mut modules = HashSet::new();
    let mut services = HashSet::new();
    for module in &manifest.modules {
        if module.runtime != Runtime::HostJs && !module.source_contracts.is_empty() {
            return Err(HostError::invalid("Source contracts require a Host JS module"));
        }
        if module.remote_contract.as_ref().is_some_and(|path|
            module.runtime != Runtime::HostJs || !valid_path(path) || !path.ends_with(".json"))
        {
            return Err(HostError::invalid("Invalid Host JS Remote contract path"));
        }
        if module.http == Some(true) && (module.runtime != Runtime::HostJs || module.remote_contract.is_none()) {
            return Err(HostError::invalid("Invalid Host JS HTTP declaration"));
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
        if module.loopback_connection.is_some() || module.lyrics_presentation.is_some()
            || module.lyrics_renderer == Some(true) || module.lyrics_background == Some(true)
            || module.desktop_wallpaper == Some(true) || module.desktop_card.is_some() || !module.lyrics_styles.is_empty()
        {
            return Err(HostError::new(ErrorCode::Unsupported, "Legacy HTML contributions are not supported; register the component as a Client plugin"));
        }
        let mut slot_ids = HashSet::new();
        let mut default_background_styles = HashSet::new();
        if module.ui_slots.len() > 64 {
            return Err(HostError::invalid("Too many UI slot contributions"));
        }
        for slot in &module.ui_slots {
            let client_home = module.runtime == Runtime::Client && slot.slot == "shell.home-layout"
                && slot.kind == PackageSlotKind::Keyed && slot.key.as_deref() == Some("home")
                && slot.view == PackageSlotView::Page && slot.requires_background != Some(true);

            let client_startup = module.runtime == Runtime::Client && slot.slot == "startup.page"
                && slot.kind == PackageSlotKind::Single && slot.view == PackageSlotView::Page
                && slot.requires_background != Some(true)
                && module.requires.iter().any(|dep| dep.service_id == "mono.startup.views" && (!dep.optional || trust == Trust::Builtin));

            let tray_item=slot.slot=="tray.menu.items";
            let wallpaper_provider=slot.slot=="wallpaper.mode";
            if wallpaper_provider && (module.runtime!=Runtime::Client || slot.kind!=PackageSlotKind::Single
                || slot.view!=PackageSlotView::Label || !manifest.permissions.iter().any(|p|p=="desktop.wallpaper.open")
                || !module.requires.iter().any(|dep|dep.service_id=="mono.wallpaper-host-service")) {
                return Err(HostError::invalid("Invalid wallpaper provider contribution"));
            }
            let valid_action_target=|service:&str,method:&str,params:&serde_json::Value|{
                valid_name(service) && module.requires.iter().any(|dep|dep.service_id==service)
                    && !method.is_empty()&&method.len()<=64&&method.as_bytes()[0].is_ascii_lowercase()
                    && method.bytes().all(|byte|byte.is_ascii_alphanumeric()||matches!(byte,b'_'|b'-'))
                    && !matches!(method,"constructor"|"prototype"|"__proto__"|"then"|"toJSON")
                    && params.is_object()&&serde_json::to_vec(params).is_ok_and(|bytes|bytes.len()<=16*1024)
            };
            let valid_slot_action=if tray_item{
                slot.kind==PackageSlotKind::List&&slot.view==PackageSlotView::Label
                    && manifest.permissions.iter().any(|p|matches!(p.as_str(),"services.call"|"services.public"))
                    && slot.action.as_ref().is_some_and(|action|valid_action_target(&action.service_id,&action.method,&action.params)
                        && action.visible_when.as_ref().is_none_or(|when|valid_action_target(&when.service_id,&when.method,&when.params)
                            && !when.equals.is_array() && !when.equals.is_object()
                            && when.equals.as_str().is_none_or(|value|value.len()<=128)))
            }else{slot.action.is_none()};
            if !valid_slot_action || !valid_name(&slot.id) || !valid_name(&slot.slot) || !slot_ids.insert(&slot.id)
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
                          && slot.view == PackageSlotView::Page && matches!(icon, "audio-lines" | "plug"))
                      || (tray_item && matches!(icon,"settings"|"plug"|"speaker")))
                })
                || (slot.requires_background == Some(true) && !manifest.modules.iter().any(|module|
                    (module.runtime == Runtime::HostJs && module.remote_contract.is_some())))
                || (slot.slot == "startup.page" && (slot.kind != PackageSlotKind::Single
                    || slot.view != PackageSlotView::Page || slot.requires_background == Some(true)))
                || (matches!(slot.view, PackageSlotView::Page | PackageSlotView::PageDialog) && !client_home && !client_startup)
            {
                return Err(HostError::invalid("Invalid UI slot contribution"));
            }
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
            Runtime::Client if trust != Trust::Builtin
                && (!javascript_entry(&module.entry)
                    || !manifest.permissions.iter().any(|permission| permission == CLIENT_EXECUTE)
                    || manifest.modules.iter().filter(|entry| entry.runtime == Runtime::Client).count() != 1
                    || manifest.modules.iter().any(|entry| !matches!(entry.runtime, Runtime::Client | Runtime::HostJs))) =>
            {
                return Err(HostError::invalid("Client packages need one JavaScript module, optional backend modules, and runtime.ui.execute"));
            }
            Runtime::HostJs if !supports_host_js(manifest) => {
                return Err(HostError::invalid("Unsupported host-js plugin declaration"));
            },
            _ => {}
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




pub const EXECUTE: &str = "runtime.host-js.execute";
pub fn supports_host_js(manifest: &Manifest) -> bool {
    host_js_module(manifest).is_some()
}

pub fn host_js_module(manifest: &Manifest) -> Option<&crate::models::plugin_host::ModuleManifest> {
    use Runtime::{Client, HostJs};
    if !manifest.permissions.iter().any(|permission| permission == EXECUTE) {
        return None;
    }
    let mut backends = manifest.modules.iter().filter(|module| module.runtime != Client);
    let module = backends.next()?;
    if backends.next().is_some() || module.runtime != HostJs || !javascript_entry(&module.entry)
        || module.provides.is_empty()
        || (module.remote_contract.is_none() && !module.requires.is_empty())
        || module.source_contracts.keys().any(|id| !module.provides.iter().any(|export| &export.service_id == id))
    {
        return None;
    }
    let mut custom = false;
    for export in &module.provides {
        let expected = match module.source_contracts.get(&export.service_id).map(String::as_str) {
            Some("music") => "3.0.0",
            Some("lyrics" | "lyrics-companion" | "covers") => "1.0.0",
            Some(_) => return None,
            None => {
                custom = true;
                continue;
            }
        };
        if export.version != expected {
            return None;
        }
    }
    (custom == module.remote_contract.is_some()).then_some(module)
}

#[cfg(test)]
mod export_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn node_runtime_removed() {
        let source = include_bytes!("test_fixtures/miot-package.json");
        let current = parse_package(source, Trust::Untrusted, env!("CARGO_PKG_VERSION")).unwrap();
        assert!(current.modules.iter().any(|module| module.runtime == Runtime::HostJs));
        let mut obsolete: serde_json::Value = serde_json::from_slice(source).unwrap();
        for module in obsolete["mono"]["plugin"]["modules"].as_array_mut().unwrap() {
            if module["runtime"] == "host-js" { module["runtime"] = json!("node"); }
        }
        assert!(parse_package(&serde_json::to_vec(&obsolete).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).is_err());
        let mut old_permission: serde_json::Value = serde_json::from_slice(source).unwrap();
        old_permission["mono"]["plugin"]["permissions"].as_array_mut().unwrap().push(json!("runtime.node.execute"));
        assert!(parse_package(&serde_json::to_vec(&old_permission).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).is_err());
    }

    #[test]
    fn miot_export_paths_are_resolved_without_duplicate_entries() {
        let source = include_bytes!("test_fixtures/miot-package.json");
        let restored = parse_package(source, Trust::Untrusted, env!("CARGO_PKG_VERSION")).unwrap();
        assert_eq!(restored.modules.iter().find(|module| module.runtime == Runtime::Client).unwrap().entry, "ui.mjs");
        assert_eq!(restored.modules.iter().find(|module| module.runtime == Runtime::HostJs).unwrap().entry, "entry.mjs");
        let mut candidate: serde_json::Value = serde_json::from_slice(source).unwrap();
        candidate["exports"] = json!({".":"./lib/index.js", "./client":"./lib/client.js"});
        for module in candidate["mono"]["plugin"]["modules"].as_array_mut().unwrap() { module.as_object_mut().unwrap().remove("entry"); }
        let manifest = parse_package(&serde_json::to_vec(&candidate).unwrap(), Trust::Untrusted, env!("CARGO_PKG_VERSION")).unwrap();
        assert_eq!(manifest.modules.iter().find(|module| module.runtime == Runtime::Client).unwrap().entry, "lib/client.js");
        assert_eq!(manifest.modules.iter().find(|module| module.runtime == Runtime::HostJs).unwrap().entry, "lib/index.js");
        let mut plugin = json!({"modules":[{"runtime":"client"},{"runtime":"host-js"}]});
        let exports = json!({".":{"types":"./lib/index.d.ts","default":"./custom/backend.mjs"},"./client":"./nested/frontend.js"});
        lower_export_entries(&mut plugin, &exports, Trust::Untrusted).unwrap();
        assert_eq!(plugin["modules"][0]["entry"],"nested/frontend.js");
        assert_eq!(plugin["modules"][1]["entry"],"custom/backend.mjs");
        for invalid in ["../escape.js", "./../escape.js", "/absolute.js", "./raw.vue", "./source.ts", "./C:/outside.js", "./a/%2e%2e/b.js"] {
            assert!(package_export(&json!({"./client":invalid}), "./client", false).is_err());
        }
        let mut duplicate = json!({"modules":[{"runtime":"client","entry":"ui.mjs"}]});
        assert!(lower_export_entries(&mut duplicate, &exports, Trust::Untrusted).is_err());
        let mut shared = json!({"modules":[{"runtime":"client"},{"runtime":"host-js"}]});
        assert!(lower_export_entries(&mut shared, &json!({".":"./same.js","./client":"./same.js"}), Trust::Untrusted).is_err());
        // Existing un-migrated packages continue to resolve their current modules.
        let legacy = parse_package(include_bytes!("test_fixtures/mcp-package.json"), Trust::Untrusted, env!("CARGO_PKG_VERSION")).unwrap();
        assert_eq!(legacy.modules.iter().find(|module| module.runtime == Runtime::Client).unwrap().entry,"ui.mjs");
    }
}
