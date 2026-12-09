use super::{
    commands::HostState,
    gateway::Binding,
    lifecycle::Lifecycle,
    remote::{
        covers, lyrics, music, native,
        registry::{Policies, Registry},
    },
    requests::Deadline,
    storage::{domain::package_catalog, sqlite::Control},
};
use crate::{
    plugin_host::js_runtime::engine::ScriptWorker,
    models::plugin_host::{remote::ProviderRuntime, DesiredState, ErrorCode, HostError, Result},
};
use serde_json::json;
use std::sync::{Arc, Mutex};

pub(crate) use super::manifest::supports_host_js as supports;
use super::manifest::EXECUTE;

pub(crate) fn source_methods(mut schema: serde_json::Value, kind: &str) -> serde_json::Value {
    let track = music::methods()["search"]["output"]["properties"]["tracks"]["items"].clone();
    if kind == "lyrics-companion" { schema.as_object_mut().unwrap().remove("search"); }
    for (name, method) in schema.as_object_mut().unwrap() {
        if name == "search" { continue; }
        let input = &mut method["input"];
        input["properties"]["track"] = track.clone();
    }
    if kind == "covers" {
        schema["resolve"]["output"] = json!({"type":["object","null"],"required":["url"],"additionalProperties":false,"properties":{"url":{"type":"string","minLength":1,"maxLength":4096}}});
    }
    schema
}

fn unavailable() -> HostError {
    HostError::new(
        ErrorCode::ServiceUnavailable,
        "Host JavaScript runtime is unavailable",
    )
}

fn script_failure(plugin: &str, method: &str, error: String) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, format!("{plugin}.{method}: {error}"))
}

fn authorized(package: &super::repository::Package) -> bool {
    package.desired == DesiredState::Enabled
        && package.data_version == package.manifest.data_version
        && package
            .grants
            .iter()
            .any(|permission| permission == EXECUTE)
}

pub(crate) fn ensure_registered(
    state: &HostState,
    db: &super::storage::domain::Domains,
) -> Result<()> {
    let control = Control::new(Deadline::after(std::time::Duration::from_secs(5)));
    let packages = package_catalog::list(db, &control)?;
    let instances = state.lifecycle.lock().map_err(|_| unavailable())?.snapshot();
    let missing = packages.into_iter().filter(|package| {
        supports(&package.manifest) && authorized(package) && !instances.iter().any(|instance| {
            instance.host_owned && instance.plugin_id == package.manifest.id
        })
    }).collect::<Vec<_>>();
    if missing.is_empty() {
        return Ok(());
    }

    let _catalog = state.catalog.lock().map_err(|_| unavailable())?;
    let mut life = state.lifecycle.lock().map_err(|_| unavailable())?;
    let mut registry = state.remote_services.lock().map_err(|_| unavailable())?;
    for candidate in missing {
        if state.third_party_startup.is_closing() { break; }
        let id = &candidate.manifest.id;
        let Some(package) = package_catalog::get(db, id, &control)? else { continue };
        if package.revision != candidate.revision || !supports(&package.manifest) || !authorized(&package) {
            continue;
        }
        if let Err(error) = register(state, db, &mut life, &mut registry, package) {
            eprintln!("[host-js] {id}: {}", error.message);
        }
    }
    Ok(())
}

fn register(
    state: &HostState,
    db: &super::storage::domain::Domains,
    life: &mut Lifecycle,
    registry: &mut Registry,
    package: super::repository::Package,
) -> Result<()> {
    super::js_runtime::lifecycle::lease(life)?;
    let id = package.manifest.id.as_str();
    let module = &package.manifest.modules[0];
    if life
        .snapshot()
        .iter()
        .any(|instance| instance.plugin_id == id && instance.host_owned)
    {
        return Ok(());
    }

    let instance =
        life.start_background(id, &package.revision, package.grants.into_iter().collect())?;
    let lease = instance.lease();
    let binding = Binding {
        plugin_id: instance.plugin_id,
        instance_id: instance.instance_id,
        revision: instance.revision,
    };
    let packages = state.packages_root.clone().ok_or_else(unavailable);
    let worker = Arc::new(Mutex::new(None::<(std::sync::Weak<std::sync::atomic::AtomicBool>, Arc<ScriptWorker>)>));
    let config_allowed = package.manifest.config_schema.is_some() && package
        .manifest
        .permissions
        .iter()
        .any(|p| p == "config.read")
        && life
            .authorize(id, &binding.instance_id, Some("config.read"))
            .is_ok();
    let mut methods = native::Methods::new();
    let mut contracts = Vec::new();
    let mut policies = Policies::new();
    for service in &module.provides {
        let contract = module.source_contracts[&service.service_id].as_str();
        let companion = contract == "lyrics-companion";
        let kind = if companion { "lyrics" } else { contract };
        let (schema, policy, names): (_, _, &[&'static str]) = match kind {
            "music" => (
                music::methods(),
                music::method_policy(),
                &["search", "qualities", "resolve"],
            ),
            "covers" => (covers::methods(), covers::method_policy(), &["resolve"]),
            _ => (
                lyrics::methods(),
                lyrics::method_policy(),
                &["search", "resolve"],
            ),
        };
        let schema = source_methods(schema, if companion { "lyrics-companion" } else { kind });
        let mut policy = policy;
        if companion { policy.remove("search"); }
        let names = if companion { &["resolve"][..] } else { names };
        let handlers = names
            .iter()
            .copied()
            .map(|method| {
                let kind = match kind {
                    "music" => "music",
                    "covers" => "covers",
                    _ => "lyrics",
                };
                let worker = worker.clone();
                let lease = lease.clone();
                let runtime_lifecycle = state.lifecycle.clone();
                let packages = packages.clone();
                let binding = binding.clone();
                let manifest = package.manifest.clone();
                let trust = package.trust;
                let export = match (kind, method) {
                    ("music", "resolve") => "resolveMusic",
                    ("lyrics", "resolve") => "resolveLyrics",
                    ("covers", "resolve") => "resolveCover",
                    _ => method,
                };
                let domains = db.clone();
                let id = id.to_owned();
                let entry = module.entry.clone();
                let handler: native::Method = Arc::new(move |params, context| {
                    let runtime_lease = super::js_runtime::lifecycle::lease(&*runtime_lifecycle.lock().map_err(|_| unavailable())?)?;
                    let mut params = params;
                    context.check()?;
                    if config_allowed {
                        let config = super::storage::domain::config::read(
                            &domains,
                            crate::models::plugin_host::config::ConfigKey {
                                id: id.clone(),
                                package_revision: binding.revision.clone(),
                            },
                            &Control::from_remote(context),
                        )?;
                        if !config.valid {
                            return Err(HostError::invalid("Invalid Source configuration"));
                        }
                        params["hostConfig"] = config.value;
                    }
                    let limit = params["limit"].as_u64();
                    let worker = {
                        let mut slot = worker.lock().map_err(|_| unavailable())?;
                        context.check()?;
                        if let Some((_, existing)) = slot.as_ref().filter(|(runtime, worker)| runtime.ptr_eq(&runtime_lease) && !worker.is_stopped()) {
                            existing.clone()
                        } else {
                            let archive = super::archive::load_with_trust(
                                packages.as_ref().map_err(Clone::clone)?,
                                &id,
                                &binding.revision,
                                trust,
                            )?;
                            if archive.manifest != manifest {
                                return Err(HostError::invalid(
                                    "Installed script manifest changed",
                                ));
                            }
                            let source = archive
                                .files
                                .get(&entry)
                                .ok_or_else(|| HostError::invalid("Script entry is missing"))?
                                .clone();
                            context.check()?;
                            let lease = lease.clone();
                            let worker_runtime_lease = runtime_lease.clone();
                            let started = Arc::new(
                                ScriptWorker::start(source, move |_| {
                                    worker_runtime_lease.upgrade().is_some_and(|flag| flag.load(std::sync::atomic::Ordering::Acquire)) && lease.upgrade().is_some_and(|flag| {
                                        flag.load(std::sync::atomic::Ordering::Acquire)
                                    })
                                })
                                .map_err(|error| script_failure(&id, "startup", error))?,
                            );
                            context.check()?;
                            *slot = Some((runtime_lease.clone(), started.clone()));
                            started
                        }
                    };
                    let response = worker
                        .call(export, params, context.deadline.remaining())
                        .map_err(|error| {
                            eprintln!("[host-js] {id}.{method} worker call failed: {error}");
                            script_failure(&id, method, error)
                        })?;
                    if !runtime_lease.upgrade().is_some_and(|flag| flag.load(std::sync::atomic::Ordering::Acquire)) { return Err(unavailable()); }
                    if kind == "lyrics" {
                        lyrics::validate_response(method, &response, limit)?;
                    }
                    Ok(response)
                });
                (method.into(), handler)
            })
            .collect();
        methods.insert(service.service_id.clone(), handlers);
        policies.insert(service.service_id.clone(), policy);
        contracts.push(
            json!({"serviceId":service.service_id,"version":service.version,"methods":schema}),
        );
    }
    let contracts = json!(contracts);
    let result = life.ready(id, &binding.instance_id).and_then(|_| {
        registry.publish_native(
            db,
            life,
            &binding,
            &module.id,
            &contracts,
            &policies,
            &Policies::new(),
            methods,
            ProviderRuntime::HostJs,
        )
    });
    if result.is_err() {
        let _ = life.request_stop(id, &binding.instance_id);
        let _ = life.stopped(id, &binding.instance_id);
    }
    result
}

pub(crate) fn retire(
    state: &HostState,
    life: &mut Lifecycle,
    id: &str,
    revision: &str,
) -> Result<bool> {
    let mut registry = state.remote_services.lock().map_err(|_| unavailable())?;
    let Some(binding) = life
        .snapshot()
        .into_iter()
        .filter(|instance| {
            instance.plugin_id == id && instance.revision == revision && instance.host_owned
        })
        .map(|instance| Binding {
            plugin_id: instance.plugin_id,
            instance_id: instance.instance_id,
            revision: instance.revision,
        })
        .find(|binding| registry.is_host_js_binding(binding))
    else {
        return Ok(false);
    };
    life.request_stop(id, &binding.instance_id)?;
    life.stopped(id, &binding.instance_id)?;
    registry.prune();
    Ok(true)
}

#[cfg(test)]
mod error_tests {
    #[test]
    fn script_errors_preserve_provider_method_and_cause() {
        let error = super::script_failure("org.mono.aq-lyrics", "search", "Error: HTTP request timed out".into());
        assert_eq!(error.message, "org.mono.aq-lyrics.search: Error: HTTP request timed out");
    }
}
