mod mutations;
mod operations;
mod read;

use super::{
    commands::HostState, gateway::Binding, lifecycle::Lifecycle,
    remote::{builtin, registry::{Policies, Registry}}, repository::Catalog,
};
use crate::models::plugin_host::Result;
use serde_json::{json, Value};
use tauri::Manager;

pub(crate) const SERVICE: &str = "mono.playback-queue-host-service";
const MANIFEST: &[u8] = include_bytes!("manifest.json");
const METHODS: &[(&str, &str)] = &[
    ("replaceQueue", "playback.queue.replace"),
    ("readQueue", "playback.queue.read"),
    ("insertNext", "playback.queue.next"),
    ("append", "playback.queue.append"),
    ("remove", "playback.queue.remove"),
    ("setPlaybackMode", "playback.queue.mode"),
    ("restoreQueue", "playback.queue.restore"),
    ("play", "playback.play"),
    ("playQueueIndex", "playback.index"),
    ("startQueue", "playback.start"),
    ("next", "playback.next"),
    ("previous", "playback.previous"),
];
fn contract() -> Value {
    serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/playback-queue-remote.json")).expect("compiled playback queue contract")
}

pub(crate) fn mount(app: &tauri::AppHandle, db: &impl Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    let methods: Policies = [(SERVICE.into(), METHODS.iter().map(|(name, _)| {
        let mut permissions = vec!["services.call".into(), "playback.read".into()];
        if !matches!(*name, "readQueue" | "next" | "previous") { permissions.push("playback.queue.write".into()); }
        if matches!(*name, "play" | "startQueue" | "playQueueIndex" | "next" | "previous") { permissions.push("playback.control".into()); }
        ((*name).into(), permissions)
    }).collect())].into();
    let events: Policies = [(SERVICE.into(), [("queue".into(), vec!["services.subscribe".into(), "playback.read".into()])].into())].into();
    let implementations = builtin::service_implementations(app, operations::dispatch, SERVICE, METHODS);
    builtin::mount(db, life, registry, MANIFEST, &json!([contract()]), &methods, &events, implementations)
}

pub(crate) fn emit(app: &tauri::AppHandle) {
    let Some(host) = app.try_state::<HostState>() else { return; };
    if let Ok(mut registry) = host.remote_services.lock() {
        if let Err(error) = registry.emit_latest_rust(SERVICE, SERVICE, "queue", &Value::Null) {
            super::runtime_log::write("warn", "playback-queue", format_args!("[playback-queue] event failed code={:?} message={}", error.code, error.message));
        }
    };
}

#[cfg(test)]
#[test]
fn playback_queue_remote_contract_can_be_registered() {
    let services = serde_json::json!([contract()]);
    let exports = [crate::models::plugin_host::ServiceExport {
        service_id: SERVICE.into(),
        version: "1.0.0".into(),
    }];
    let methods = crate::plugin_host::remote::contract::methods(&services, &exports).expect("valid playback contract");
    for (method, _) in METHODS {
        assert!(methods[SERVICE].contains_key(*method));
        assert!(!super::playback_remote::METHODS.iter().any(|(name, _)| name == method));
    }
    let output = &methods[SERVICE]["readQueue"].output;
    let queue = serde_json::json!({
        "currentIndex": null, "currentSource": null, "playbackMode": "repeat",
        "sources": [], "tracks": []
    });
    assert!(output.accepts(&queue));
    assert!(!output.accepts(&Value::String(queue.to_string())));
}
