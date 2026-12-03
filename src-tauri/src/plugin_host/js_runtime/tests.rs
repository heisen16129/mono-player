use super::engine::ScriptWorker;
use std::time::Duration;
use serde_json::json;

#[test]
fn executes_async_export() {
    let worker = ScriptWorker::start(b"export async function calculate(input) { return {value: await Promise.resolve(input.value * 2)}; }".to_vec(), |_| false).unwrap();
    assert_eq!(worker.call("calculate", json!({"value": 21}), Duration::from_secs(2)).unwrap(), json!({"value": 42}));
}

#[test]
fn interrupts_unbounded_script() {
    let worker = ScriptWorker::start(b"export function spin() { while (true) {} }".to_vec(), |_| false).unwrap();
    assert!(worker.call("spin", json!({}), Duration::from_secs(2)).is_err());
}

#[test]
fn runtime_must_be_running() {
    assert!(super::lifecycle::lease(&crate::plugin_host::lifecycle::Lifecycle::default()).is_err());
}

#[test]
fn manifest_is_builtin_rust_plugin() {
    let manifest = crate::plugin_host::manifest::parse(include_bytes!("manifest.json"), crate::plugin_host::manifest::Trust::Builtin, env!("CARGO_PKG_VERSION")).unwrap();
    assert_eq!(manifest.id, "mono.js-runtime");
    assert_eq!(manifest.modules.len(), 1);
}
