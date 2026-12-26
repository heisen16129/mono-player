use super::{unavailable, EXECUTE};
use crate::{
    models::{plugin_host::{DesiredState, ErrorCode, HostError, Request, Result, Runtime, API_VERSION}, sqlite_domain::RecordRuntime},
    plugin_host::{
        CoreState,
        gateway::{self, Binding},
        js_runtime::engine::HostRequest,
        lifecycle::Lifecycle,
        remote::client as remote_client,
        repository,
        requests::Deadline,
        storage::{self, domain::Domains, sqlite::Control},
    },
};
use serde_json::{json, Value};
use std::{sync::{atomic::Ordering, Arc}, time::Duration};


pub(super) fn handler(state: std::sync::Weak<CoreState>, binding: Binding, module: String, media_allowed: bool) -> HostRequest {
    Arc::new(move |method, mut params| {
        let mut request_id = uuid::Uuid::new_v4().simple().to_string();
        let mut timeout = 5000;
        if let Some(options) = params.get("__monoHostOptions") {
            if let Some(id) = options["requestId"].as_str() {
                if id.is_empty() || id.len()>128 || !id.bytes().all(|c|c.is_ascii_alphanumeric() || c==b'-' || c==b'_') {
                    return json!({"ok":false,"error":HostError::invalid("Invalid request identifier")});
                }
                request_id = id.into();
            }
            if let Some(ms) = options["timeoutMs"].as_u64() { timeout = ms.clamp(1000,30_000); }
            params = params["params"].clone();
        }
        let request = Request {
            api_version: API_VERSION,
            request_id,
            method,
            params,
        };
        let Some(state)=state.upgrade() else {return json!({"ok":false,"error":unavailable()});};
        let deadline = Deadline::after(Duration::from_millis(timeout));
        match dispatch(&state, &binding, &module, &request, deadline, media_allowed) {
            Ok(data) => json!({ "ok": true, "data": data }),
            Err(error) => json!({ "ok": false, "error": error }),
        }
    })
}

fn authorize(db: &Domains, life: &Lifecycle, binding: &Binding, module: &str) -> Result<()> {
    let instance = life.authorize(&binding.plugin_id, &binding.instance_id, Some(EXECUTE))?;
    life.require_gateway()?;
    let package = repository::get(db, &binding.plugin_id)?.ok_or_else(unavailable)?;
    if !instance.host_owned
        || instance.revision != binding.revision
        || package.revision != binding.revision
        || package.desired != DesiredState::Enabled
        || package.data_version != package.manifest.data_version
        || !package.grants.iter().any(|grant| grant == EXECUTE)
        || !package.manifest.modules.iter().any(|item|
            item.id == module && item.runtime == Runtime::HostJs && item.remote_contract.is_some())
    {
        return Err(HostError::new(ErrorCode::PermissionDenied, "Host JS consumer identity is invalid"));
    }
    Ok(())
}

fn dispatch(
    state: &CoreState,
    binding: &Binding,
    module: &str,
    request: &Request,
    deadline: Deadline,
    media_allowed: bool,
) -> Result<Value> {
    let life = deadline.lock(&state.lifecycle)?;
    if matches!(request.method.as_str(), "services.catalog" | "services.resolve" | "services.call" | "services.release"
        | "services.resources.prepare" | "services.resources.read" | "services.resources.release"
        | "services.cancel")
    {
        return remote_client::dispatch_with_lifecycle(
            state, binding, module, request, deadline, Arc::new(|_| {}), life,
            |db, life| authorize(db, life, binding, module),
        );
    }
    let db = state.domains.as_ref().ok_or_else(unavailable)?;
    authorize(db, &life, binding, module)?;
    // Only a live, authorized isolated runtime may request metadata. Audio
    // bytes are never returned through the Mono process or its gateway.
    if request.method.starts_with("media.") {
        if !media_allowed { return Err(HostError::new(ErrorCode::PermissionDenied, "Host JS media access requires an isolated HTTP module and source.media.read")); }
        let instance = life.authorize(&binding.plugin_id, &binding.instance_id, Some("source.media.read"))?;
        let lease = instance.lease();
        match request.method.as_str() {
            "media.track" => {
                use crate::plugin_host::library_remote::{models::library_api::TrackQuery, repository::library_domain::playback};
                let track_id = request.params["trackId"].as_i64().filter(|id|*id>0).ok_or_else(|| HostError::invalid("Invalid media track ID"))?;
                drop(life);
                let control = Control::checked(deadline, move || if lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)) { Ok(()) } else { Err(unavailable()) });
                let track = playback::playback_track(db, TrackQuery { track_id }, &control)?.ok_or_else(unavailable)?;
                return Ok(json!({"path":track.path}));
            }
            "media.transcodePlan" => {
                let key=request.params["key"].as_str().filter(|key|key.len()==32 && key.bytes().all(|b|b.is_ascii_hexdigit()))
                    .ok_or_else(||HostError::invalid("Invalid audio stream key"))?;
                return state.audio_stream_plans.lock().map_err(|_|unavailable())?.redeem(binding,module,key);
            }
            "media.cover" => {
                let url = request.params["url"].as_str().ok_or_else(|| HostError::invalid("Invalid artwork URL"))?;
                let id = state.file_resources.lock().map_err(|_| unavailable())?.as_ref()
                    .and_then(|files| files.loopback_resource(url, Some(binding))).ok_or_else(|| HostError::new(ErrorCode::PermissionDenied, "Artwork is not owned by this plugin"))?;
                return Ok(json!({"id":id}));
            }
            "media.releaseCover" => {
                let id = request.params["id"].as_str().ok_or_else(|| HostError::invalid("Invalid artwork identifier"))?;
                let closed = state.file_resources.lock().map_err(|_| unavailable())?.as_ref().is_some_and(|files| files.close(id,binding));
                return Ok(Value::Bool(closed));
            }
            _ => return Err(HostError::new(ErrorCode::Unsupported,"Unknown media metadata method")),
        }
    }
    if request.method == "events.publish" {
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        struct Publish { service_id: String, topic: String, data: Value }
        let params: Publish = serde_json::from_value(request.params.clone())
            .map_err(|_| HostError::invalid("Invalid remote event"))?;
        return state.remote_services.lock().map_err(|_| unavailable())?
            .emit(binding, &params.service_id, &params.topic, &params.data);
    }
    if request.method != "config.get" && !request.method.starts_with("storage.") {
        return Err(HostError::new(ErrorCode::Unsupported, "Host JS method is not supported"));
    }
    let raw = serde_json::to_vec(request).map_err(|_| HostError::invalid("Invalid host request"))?;
    let lease = life.authorize(&binding.plugin_id, &binding.instance_id, Some(EXECUTE))?.lease();
    gateway::dispatch_with(&life, binding, &raw, |_| Ok(Value::Null))?;
    drop(life);
    let control = Control::checked(deadline, move || {
        if lease.upgrade().is_some_and(|lease| lease.load(Ordering::Acquire)) {
            Ok(())
        } else {
            Err(HostError::new(ErrorCode::PluginDisabled, "Host JS instance was revoked"))
        }
    });
    if request.method == "config.get" {
        return crate::plugin_host::configuration::runtime::dispatch(db,binding,request,crate::models::plugin_host::config::ConfigRuntime::HostJs,&control);
    }
    storage::dispatch_native(db, binding, request, RecordRuntime::HostJs, &control, true)
}
