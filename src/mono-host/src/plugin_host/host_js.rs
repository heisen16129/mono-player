use super::{
    CoreState,
    gateway::Binding,
    lifecycle::Lifecycle,
    remote::{
        covers, generic, lyrics, music, native,
        registry::{Policies, Registry},
    },
    requests::Deadline,
    storage::{domain::package_catalog, sqlite::Control},
};
use crate::{
    plugin_host::js_runtime::engine::ScriptWorker,
    models::plugin_host::{remote::ProviderRuntime, DesiredState, ErrorCode, HostError, Result},
};
use serde_json::{json, Value};
use std::{
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex, Weak},
};

pub use super::manifest::supports_host_js as supports;
use super::manifest::EXECUTE;
mod requests;
pub mod process;

enum Worker { Script(ScriptWorker), Process(process::Process) }
impl Worker {
    fn is_stopped(&self) -> bool { match self { Self::Script(w) => w.is_stopped(), Self::Process(w) => w.is_stopped() } }
    fn call(&self, method: &str, input: Value, timeout: std::time::Duration,cancelled:Arc<AtomicBool>) -> std::result::Result<Value,String> {
        match self { Self::Script(w) => w.call_cancelable(method,input,timeout,cancelled), Self::Process(w) => w.call_cancelable(method,input,timeout,cancelled) }
    }
    fn start_plugin(&self) -> std::result::Result<(),String> { match self { Self::Script(w) => w.start_plugin(), Self::Process(w) => w.start_plugin() } }
}





fn start_worker(
    source: Vec<u8>,
    methods: Arc<[String]>,
    runtime: Weak<AtomicBool>,
    lease: Weak<AtomicBool>,
    id: &str,
    host_request: Option<crate::plugin_host::js_runtime::engine::HostRequest>,
    process: Option<(&Arc<super::subprocess::service::Service>, &Binding, bool)>,
) -> Result<Arc<Worker>> {
    if let Some((service, binding, media_allowed)) = process {
        return process::Process::start(service, binding, source, methods, runtime, lease, host_request.ok_or_else(unavailable)?, media_allowed)
            .map(Worker::Process).map(Arc::new).map_err(|error| script_failure(id, "startup", error));
    }
    ScriptWorker::start(source, methods, move |_| {
        runtime.upgrade().is_some_and(|flag| flag.load(Ordering::Acquire))
            && lease.upgrade().is_some_and(|flag| flag.load(Ordering::Acquire))
    }, host_request)
    .map(Worker::Script).map(Arc::new)
    .map_err(|error| script_failure(id, "startup", error))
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

pub fn ensure_registered(
    state: &Arc<CoreState>,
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

    let mut initializers = Vec::new();
    let catalog = state.catalog.lock().map_err(|_| unavailable())?;
    let mut life = state.lifecycle.lock().map_err(|_| unavailable())?;
    let mut registry = state.remote_services.lock().map_err(|_| unavailable())?;
    for candidate in missing {
        if state.third_party_startup.is_closing() { break; }
        let id = &candidate.manifest.id;
        let Some(package) = package_catalog::get(db, id, &control)? else { continue };
        if package.revision != candidate.revision || !supports(&package.manifest) || !authorized(&package)
            || state.host_js_paused.lock().map_err(|_|unavailable())?.contains(&(id.to_owned(), package.revision.clone())) {
            continue;
        }
        match register(state, db, &mut life, &mut registry, package) {
            Ok(Some(initializer)) => initializers.push(initializer),
            Ok(None) => {}
            Err(error) => eprintln!("[host-js] {id}: {}", error.message),
        }
    }
    drop(registry);
    drop(life);
    drop(catalog);
    for initializer in initializers {
        if let Err(error) = initialize(state,initializer) { eprintln!("[host-js] startup: {}",error.message); }
    }
    Ok(())
}

type Initializer = (Binding, Arc<Worker>, Arc<AtomicBool>);

fn initialize(state:&CoreState, (binding, worker, initialized): Initializer) -> Result<Binding> {
    if let Err(error)=worker.start_plugin() {
        let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;
        let _=life.request_stop(&binding.plugin_id,&binding.instance_id);
        let _=life.stopped(&binding.plugin_id,&binding.instance_id);
        state.remote_services.lock().map_err(|_|unavailable())?.prune();
        return Err(script_failure(&binding.plugin_id,"startup",error));
    }
    initialized.store(true,Ordering::Release);
    Ok(binding)
}

pub fn supports_background(manifest:&crate::models::plugin_host::Manifest)->bool {
    super::manifest::host_js_module(manifest).is_some_and(|module|module.http==Some(true))
}
pub fn start_background(state:&Arc<CoreState>,id:&str,revision:&str,deadline:Deadline)->Result<Binding> {
    let db=state.domains.as_ref().ok_or_else(unavailable)?;
    let control=Control::new(deadline);
    let catalog=state.catalog.lock().map_err(|_|unavailable())?;
    let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;
    let mut registry=state.remote_services.lock().map_err(|_|unavailable())?;
    let package=package_catalog::get(db,id,&control)?.ok_or_else(unavailable)?;
    if package.revision!=revision || !supports_background(&package.manifest) || !authorized(&package) {
        return Err(HostError::new(ErrorCode::PermissionDenied,"Host JS background package is unavailable or not authorized"));
    }
    state.host_js_paused.lock().map_err(|_|unavailable())?.remove(&(id.to_owned(),revision.to_owned()));
    if let Some(instance)=life.snapshot().into_iter().find(|instance|
        instance.host_owned && instance.plugin_id==id && instance.revision==revision) {
        return Ok(Binding { plugin_id:instance.plugin_id,instance_id:instance.instance_id,revision:instance.revision });
    }
    let initializer=register(state,db,&mut life,&mut registry,package)?.ok_or_else(unavailable)?;
    drop(registry);drop(life);drop(catalog);
    initialize(state,initializer)
}
pub fn stop_background(state:&CoreState,id:&str,revision:&str,instance_id:&str,deadline:Deadline)->Result<bool> {
    let db=state.domains.as_ref().ok_or_else(unavailable)?;
    let control=Control::new(deadline);
    let _catalog=state.catalog.lock().map_err(|_|unavailable())?;
    let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;
    let package=package_catalog::get(db,id,&control)?.ok_or_else(unavailable)?;
    if package.revision!=revision || !supports_background(&package.manifest) {
        return Err(HostError::new(ErrorCode::PermissionDenied,"Host JS background package revision changed"));
    }
    if !life.snapshot().iter().any(|instance|instance.host_owned && instance.plugin_id==id
        && instance.revision==revision && instance.instance_id==instance_id) { return Ok(false); }
    state.host_js_paused.lock().map_err(|_|unavailable())?.insert((id.to_owned(),revision.to_owned()));
    retire(state,&mut life,id,revision)
}

fn register(
    state: &Arc<CoreState>,
    db: &super::storage::domain::Domains,
    life: &mut Lifecycle,
    registry: &mut Registry,
    package: super::repository::Package,
) -> Result<Option<Initializer>> {
    let runtime = super::js_runtime::lifecycle::lease(life)?;
    let id = package.manifest.id.as_str();
    let module = super::manifest::host_js_module(&package.manifest).ok_or_else(unavailable)?;
    if life
        .snapshot()
        .iter()
        .any(|instance| instance.plugin_id == id && instance.host_owned)
    {
        return Ok(None);
    }

    let packages = state.packages_root.clone().ok_or_else(unavailable);
    let (mut contracts, mut policies, event_policies, source) = if module.remote_contract.is_some() {
        let mut archive = super::archive::load_with_trust(
            packages.as_ref().map_err(Clone::clone)?, id, &package.revision, package.trust,
        )?;
        if archive.manifest != package.manifest {
            return Err(HostError::invalid("Installed script manifest changed"));
        }
        let (contracts, policies, event_policies) = custom_contracts(module, &archive.files)?;
        let source = archive.files.remove(&module.entry)
            .ok_or_else(|| HostError::invalid("Script entry is missing"))?;
        (contracts, policies, event_policies, Some(source))
    } else {
        (Vec::new(), Policies::new(), Policies::new(), None)
    };
    // The trusted Host JS module declares its transport. Data access remains a
    // separate existing permission, irrespective of the HTTP protocol it exports.
    let independent_http = module.http == Some(true);
    let media_allowed = independent_http
        && package.manifest.permissions.iter().any(|permission| permission == "source.media.read")
        && package.grants.iter().any(|grant| grant == "source.media.read");
    let subprocess = independent_http.then(|| state.subprocess.clone());
    let instance =
        life.start_background(id, &package.revision, package.grants.into_iter().collect())?;
    let lease = instance.lease();
    let binding = Binding {
        plugin_id: instance.plugin_id,
        instance_id: instance.instance_id,
        revision: instance.revision,
    };
    let required: Arc<[String]> = policies.values()
        .flat_map(|methods| methods.keys().cloned())
        .collect();
    let worker = Arc::new(Mutex::new(None::<(Weak<AtomicBool>, Arc<Worker>)>));
    let config_allowed = package.manifest.config_schema.is_some() && package
        .manifest
        .permissions
        .iter()
        .any(|p| p == "config.read")
        && life
            .authorize(id, &binding.instance_id, Some("config.read"))
            .is_ok();
    let host_request = module.remote_contract.as_ref()
        .map(|_| requests::handler(Arc::downgrade(state), binding.clone(), module.id.clone(), media_allowed));
    let initialized = Arc::new(AtomicBool::new(host_request.is_none()));
    let mut methods = native::Methods::new();
    for service in &module.provides {
        let kind = module.source_contracts.get(&service.service_id).map(String::as_str);
        let names: Vec<String> = if let Some(kind) = kind {
            let (schema, mut policy) = match kind {
                "music" => (music::methods(), music::method_policy()),
                "covers" => (covers::methods(), covers::method_policy()),
                _ => (lyrics::methods(), lyrics::method_policy()),
            };
            let schema = source_methods(schema, kind);
            if kind == "lyrics-companion" {
                policy.remove("search");
            }
            let names = policy.keys().cloned().collect();
            policies.insert(service.service_id.clone(), policy);
            contracts.push(json!({"serviceId":service.service_id,"version":service.version,"methods":schema}));
            names
        } else {
            policies[&service.service_id].keys().cloned().collect()
        };
        let source_service = kind.is_some();
        let lyrics_service = matches!(kind, Some("lyrics" | "lyrics-companion"));
        let handlers = names
            .into_iter()
            .map(|method| {
                let worker = worker.clone();
                let lease = lease.clone();
                let runtime_lifecycle = state.lifecycle.clone();
                let packages = packages.clone();
                let binding = binding.clone();
                let manifest = package.manifest.clone();
                let trust = package.trust;
                let export = match (kind, method.as_str()) {
                    (Some("music"), "resolve") => "resolveMusic",
                    (Some("lyrics" | "lyrics-companion"), "resolve") => "resolveLyrics",
                    (Some("covers"), "resolve") => "resolveCover",
                    _ => &method,
                }.to_owned();
                let required = required.clone();
                let host_request = host_request.clone();
                let subprocess = subprocess.clone();
                let initialized = initialized.clone();
                let method_name = method.clone();
                let domains = db.clone();
                let id = id.to_owned();
                let entry = module.entry.clone();
                let handler: native::Method = Arc::new(move |params, context| {
                    if !initialized.load(Ordering::Acquire) {
                        return Err(unavailable());
                    }
                    let runtime_lease = super::js_runtime::lifecycle::lease(&*runtime_lifecycle.lock().map_err(|_| unavailable())?)?;
                    let mut params = params;
                    context.check()?;
                    if config_allowed && source_service {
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
                            let started = start_worker(source, required.clone(),
                                runtime_lease.clone(), lease.clone(), &id, host_request.clone(), subprocess.as_ref().map(|s| (s, &binding, media_allowed)))?;
                            if host_request.is_some() {
                                started.start_plugin().map_err(|error| script_failure(&id, "startup", error))?;
                            }
                            context.check()?;
                            *slot = Some((runtime_lease.clone(), started.clone()));
                            started
                        }
                    };
                    let response=worker.call(&export,params,context.deadline.remaining(),context.ticket.cancel_flag());
                    context.check()?;
                    let response=response.map_err(|error| {
                            eprintln!("[host-js] {id}.{method_name} worker call failed: {error}");
                            script_failure(&id, &method_name, error)
                        })?;
                    if !runtime_lease.upgrade().is_some_and(|flag| flag.load(std::sync::atomic::Ordering::Acquire)) { return Err(unavailable()); }
                    if lyrics_service {
                        lyrics::validate_response(&method_name, &response, limit)?;
                    }
                    Ok(response)
                });
                (method, handler)
            })
            .collect();
        methods.insert(service.service_id.clone(), handlers);
    }
    let contracts = json!(contracts);
    let mut started_worker = None;
    let result = (|| {
        if let Some(source) = source {
            let started = start_worker(source, required, runtime.clone(), lease.clone(), id, host_request, subprocess.as_ref().map(|s| (s, &binding, media_allowed)))?;
            *worker.lock().map_err(|_| unavailable())? = Some((runtime.clone(), started.clone()));
            started_worker = Some(started);
        }
        life.ready(id, &binding.instance_id)?;
        registry.publish_native(
            db,
            life,
            &binding,
            &module.id,
            &contracts,
            &policies,
            &event_policies,
            methods,
            ProviderRuntime::HostJs,
        )
    })();
    if result.is_err() {
        let _ = life.request_stop(id, &binding.instance_id);
        let _ = life.stopped(id, &binding.instance_id);
    }
    result?;
    Ok(started_worker.map(|worker| (binding, worker, initialized)))
}

pub fn retire(
    state: &CoreState,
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
mod http_package_tests {
    use super::*;
    #[test]
    #[ignore = "requires local package artifacts specified in MONO_TEST_HTTP_PACKAGES"]
    fn verifies_admitted_http_packages() {
        let paths=std::env::var_os("MONO_TEST_HTTP_PACKAGES").expect("package paths");
        for path in std::env::split_paths(&paths) {
            let bytes=std::fs::read(&path).expect("read test archive");
            let archive=super::super::package::inspect(&bytes,super::super::manifest::Trust::TrustedExternal,env!("CARGO_PKG_VERSION"))
                .unwrap_or_else(|error|panic!("{}: {}",path.display(),error.message));
            assert!(supports_background(&archive.manifest));
            validate_contracts(&archive.manifest,&archive.files).unwrap_or_else(|error|panic!("{}: {}",path.display(),error.message));
            eprintln!("Admitted HTTP package and Remote contracts: {}",archive.manifest.id);
        }
    }
}


pub fn source_methods(mut schema: serde_json::Value, kind: &str) -> serde_json::Value {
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


use std::collections::BTreeMap;
pub fn validate_contracts(
    manifest: &crate::models::plugin_host::Manifest,
    files: &BTreeMap<String, Vec<u8>>,
) -> Result<()> {
    if let Some(module) = super::manifest::host_js_module(manifest) {
        custom_contracts(module, files)?;
    }
    Ok(())
}

pub fn custom_contracts(
    module: &crate::models::plugin_host::ModuleManifest,
    files: &BTreeMap<String, Vec<u8>>,
) -> Result<(Vec<Value>, Policies, Policies)> {
    let Some(path) = &module.remote_contract else {
        return Ok((Vec::new(), Policies::new(), Policies::new()));
    };
    let bytes = files.get(path).ok_or_else(|| HostError::invalid("Host JS Remote contract is missing"))?;
    let value: Value = serde_json::from_slice(bytes)
        .map_err(|_| HostError::invalid("Invalid Host JS Remote contract JSON"))?;
    let contracts = value.as_array()
        .ok_or_else(|| HostError::invalid("Host JS Remote contract must be an array"))?;
    let exports = module.provides.iter()
        .filter(|export| !module.source_contracts.contains_key(&export.service_id))
        .cloned().collect::<Vec<_>>();
    let (policies, event_policies) = generic::policies(&value, &exports)?;
    Ok((contracts.clone(), policies, event_policies))
}


