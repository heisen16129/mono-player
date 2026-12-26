mod mutations;
mod operations;
mod read;

use super::{
    commands::HostState, gateway::Binding, lifecycle::Lifecycle,
    remote::{builtin, registry::{Policies, Registry}}, repository::Catalog,
};
use crate::models::plugin_host::Result;
use serde_json::{json, Value};


pub const SERVICE: &str = "mono.playback-queue-host-service";
const MANIFEST: &[u8] = include_bytes!("package.json");
const METHODS: &[(&str, &str)] = &[
    ("replaceQueue", "playback.queue.replace"),
    ("readQueue", "playback.queue.read"),
    ("insertNext", "playback.queue.next"),
    ("append", "playback.queue.append"),
    ("remove", "playback.queue.remove"),
    ("editPositions", "playback.queue.positions"),
    ("setPlaybackMode", "playback.queue.mode"),
    ("togglePlaybackMode", "playback.queue.mode.toggle"),
    ("restoreQueue", "playback.queue.restore"),
    ("play", "playback.play"),
    ("playQueueIndex", "playback.index"),
    ("startQueue", "playback.start"),
    ("next", "playback.next"),
    ("randomNext", "playback.next.random"),
    ("previous", "playback.previous"),
];
fn contract() -> Value {
    serde_json::from_slice(include_bytes!("../../../contracts/src/playback-queue-remote.json")).expect("compiled playback queue contract")
}

pub fn mount(app: &crate::context::HostContext, db: &impl Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    let methods: Policies = [(SERVICE.into(), METHODS.iter().map(|(name, _)| {
        let mut permissions = vec!["services.call".into(), "playback.read".into()];
        if !matches!(*name, "readQueue" | "next" | "randomNext" | "previous") { permissions.push("playback.queue.write".into()); }
        if matches!(*name, "play" | "startQueue" | "playQueueIndex" | "next" | "randomNext" | "previous") { permissions.push("playback.control".into()); }
        ((*name).into(), permissions)
    }).collect())].into();
    let events: Policies = [(SERVICE.into(), [("queue".into(), vec!["services.subscribe".into(), "playback.read".into()])].into())].into();
    let implementations = builtin::service_implementations(app, operations::dispatch, SERVICE, METHODS);
    builtin::mount(db, life, registry, MANIFEST, &json!([contract()]), &methods, &events, implementations)
}

pub fn emit(app: &crate::context::HostContext) {
    let Some(host) = app.try_state::<HostState>() else { return; };
    if let Ok(mut registry) = host.remote_services.lock() {
        if let Err(error) = registry.emit_latest_rust(SERVICE, SERVICE, "queue", &Value::Null) {
            super::runtime_log::write("warn", "playback-queue", format_args!("[playback-queue] event failed code={:?} message={}", error.code, error.message));
        }
    };
}
