use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub(crate) struct ServiceExport {
    service_id: String,
    version: String,
}

include!("../src/plugin_host/builtin_core_services.in");

pub(super) fn validate(platform: &str, profiles: &[(String, String)]) {
    let sources: &[&[u8]] = include!("../src/plugin_host/application_manifests.in");
    let manifests: HashMap<String, Value> = sources.iter()
        .map(|source| builtin_client(source))
        .filter(|manifest| platform != "web" || !matches!(manifest["id"].as_str(),
            Some("mono.desktop-lyrics" | "mono.window-controls-ui" | "mono.shortcuts")))
        .map(|manifest| (manifest["id"].as_str().unwrap().to_owned(), manifest))
        .collect();
    let (_, default) = profiles.iter().find(|(name, _)| name == "all")
        .unwrap_or_else(|| panic!("missing {platform}/all.json"));
    let default: Value = serde_json::from_str(default)
        .unwrap_or_else(|error| panic!("{platform}/all.json: {error}"));
    let required: HashSet<_> = rows(&default["entries"])
        .filter(|entry| entry["optional"].as_bool() == Some(false))
        .filter_map(|entry| entry["id"].as_str())
        .collect();

    let required_hosts: HashSet<_> = rows(&default["requiredHosts"]).map(|id| {
        id.as_str().expect("required host plugin ID")
    }).collect();

    for (name, source) in profiles {
        let label = format!("{platform}/{name}.json");
        let document: Value = serde_json::from_str(source).unwrap_or_else(|error| panic!("{label}: {error}"));
        check_keys(&document, &["schemaVersion", "entries", "requiredHosts"], &label);
        let hosts: Vec<_> = document["requiredHosts"].as_array()
            .expect("requiredHosts array").iter().map(|id| id.as_str().expect("required host plugin ID")).collect();
        let unique: HashSet<_> = hosts.iter().copied().collect();
        assert_eq!(hosts.len(), unique.len(), "{label}: duplicate required host plugin");
        assert_eq!(unique, required_hosts, "{label}: inconsistent required host plugins");
        assert_eq!(document["schemaVersion"].as_u64(), Some(1), "{label}: unsupported schema version");
        assert!(document["entries"].is_array(), "{label}: missing entries array");
        let mut ids = HashSet::new();
        let mut enabled = Vec::new();
        for entry in rows(&document["entries"]) {
            check_keys(entry, &["id", "name", "optional", "disabled", "config"], &label);
            let id = entry["id"].as_str().unwrap_or_else(|| panic!("{label}: missing plugin ID"));
            let manifest = manifests.get(id).unwrap_or_else(|| panic!("{label}: unknown plugin {id}"));
            assert!(ids.insert(id), "{label}: duplicate plugin {id}");
            assert_eq!(entry["name"].as_str(), Some(id), "{label}: invalid name for {id}");
            let optional = entry["optional"].as_bool().unwrap_or_else(|| panic!("{label}: missing optional flag for {id}"));
            assert!(optional != required.contains(id), "{label}: inconsistent optional flag for {id}");
            let disabled = entry.get("disabled").map(|value| value.as_bool().unwrap_or_else(|| panic!("{label}: invalid disabled flag for {id}"))).unwrap_or(false);
            assert!(!disabled || optional, "{label}: required plugin {id} is disabled");
            if !disabled { enabled.push(manifest); }
        }
        assert_eq!(ids.len(), manifests.len(), "{label}: incomplete plugin list");
        let mut services: HashMap<_, _> = core_services().into_iter()
            .map(|service| (service.service_id, service.version))
            .collect();
        for service in enabled.iter().flat_map(|manifest| rows(&manifest["modules"]))
            .flat_map(|module| rows(&module["provides"])) {
            let id = service["serviceId"].as_str().unwrap();
            let version = service["version"].as_str().unwrap();
            assert!(services.insert(id.to_owned(), version.to_owned()).is_none(), "{label}: duplicate provider for {id}");
        }
        for manifest in enabled {
            for requirement in rows(&manifest["modules"]).flat_map(|module| rows(&module["requires"])) {
                let id = requirement["serviceId"].as_str().unwrap();
                let application_context = manifest["id"] == "mono.desktop-lyrics" && id == "mono.application.context";
                if requirement["optional"] != true || application_context {
                    let version = services.get(id).unwrap_or_else(|| panic!("{label}: plugin {} requires {id}", manifest["id"]));
                    let version = semver::Version::parse(version).expect("builtin service version");
                    let range = semver::VersionReq::parse(requirement["version"].as_str().unwrap())
                        .expect("builtin service version requirement");
                    assert!(range.matches(&version), "{label}: plugin {} requires {id} {range}, found {version}", manifest["id"]);
                }
            }
        }
    }
}

fn builtin_client(source: &[u8]) -> Value {
    let package: Value = serde_json::from_slice(source).expect("builtin package.json");
    let mut declaration = package["mono"]["plugin"].clone();
    assert_eq!(package["name"], declaration["id"], "builtin package identity");
    let client = &package["mono"]["client"];
    let requirements: Vec<_> = rows(&client["inject"]).chain(rows(&client["hostRequires"]))
        .filter(|requirement| requirement["host"] != false)
        .map(|requirement| {
            let service = requirement.as_str().or_else(|| requirement["serviceId"].as_str())
                .expect("builtin Client service ID");
            serde_json::json!({
                "serviceId": service,
                "version": requirement["version"].as_str().unwrap_or("*"),
                "optional": requirement["optional"].as_bool().unwrap_or(false),
            })
        })
        .collect();
    let modules = declaration["modules"].as_array_mut().expect("builtin modules");
    assert_eq!(modules.len(), 1, "builtin Client package must have one module");
    assert_eq!(modules[0]["runtime"], "client", "expected a builtin Client");
    assert!(rows(&modules[0]["requires"]).next().is_none(), "duplicate builtin dependencies");
    modules[0]["requires"] = Value::Array(requirements);
    declaration
}

fn check_keys(value: &Value, allowed: &[&str], label: &str) {
    let object = value.as_object().unwrap_or_else(|| panic!("{label}: expected object"));
    for key in object.keys() {
        assert!(allowed.contains(&key.as_str()), "{label}: unknown field {key}");
    }
}

fn rows(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

pub(super) fn validate_cli(profiles: &[(String, String)]) {
    let infrastructure = [
        "mono.subprocess", "mono.gateway-host-service", "mono.http-server", "mono.plugin-manager-host-service", "mono.file-operations-host-service", "mono.file-storage-host-service",
        "mono.library-host-service", "mono.favorite-host-service", "mono.playlist-host-service", "mono.local-lyrics-host-service", "mono.cli", "mono.ipc-server",
    ];
    let (_, default) = profiles.iter().find(|(name, _)| name == "all").expect("missing cli/all.json");
    let default: Value = serde_json::from_str(default).expect("valid cli/all.json");
    let required: HashSet<_> = rows(&default["entries"])
        .filter(|entry| entry["optional"].as_bool() == Some(false))
        .filter_map(|entry| entry["id"].as_str())
        .collect();
    assert!(infrastructure.iter().all(|id| required.contains(id)), "cli/all.json: missing CLI infrastructure");
    for (name, source) in profiles {
        let label = format!("cli/{name}.json");
        let document: Value = serde_json::from_str(source).unwrap_or_else(|error| panic!("{label}: {error}"));
        check_keys(&document, &["schemaVersion", "entries"], &label);
        assert_eq!(document["schemaVersion"].as_u64(), Some(1), "{label}: unsupported schema version");
        let mut ids = HashSet::new();
        for entry in rows(&document["entries"]) {
            check_keys(entry, &["id", "optional"], &label);
            let id = entry["id"].as_str().expect("CLI entry requires an ID");
            let optional = matches!(id, "mono.download-host-service" | "mono.js-runtime" | "mono.music-source-host-service");
            assert!(required.contains(&id) || optional, "{label}: unknown plugin {id}");
            assert!(ids.insert(id), "{label}: duplicate plugin {id}");
            assert_eq!(entry["optional"].as_bool(), Some(!required.contains(id)), "{label}: incorrect optional flag for {id}");
        }
        assert!(required.iter().all(|id| ids.contains(id)), "{label}: missing mandatory CLI plugin");
        assert!(!ids.contains("mono.music-source-host-service") || ids.contains("mono.download-host-service"),
            "{label}: mono.music-source-host-service requires mono.download-host-service");
        assert!(!ids.contains("mono.music-source-host-service") || ids.contains("mono.js-runtime"),
            "{label}: CLI online sources require the Host JS runtime");
    }
}
