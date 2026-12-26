
use serde_json::{json, Value};
use super::SERVICE;

pub(super) fn changed(app:&crate::context::HostContext){let Some(state)=app.try_state::<crate::plugin_host::commands::HostState>()else{return;};if let Ok(mut registry)=state.remote_services.lock(){if registry.rust_provider_binding(SERVICE,SERVICE).is_some(){let _=registry.emit_latest_rust(SERVICE,SERVICE,"changed",&Value::Null);}};}

pub(super) fn output_device_fallback(app: &crate::context::HostContext, previous_device_id: &str) {
    let Some(state) = app.try_state::<crate::plugin_host::commands::HostState>() else { return; };
    if let Ok(mut registry) = state.remote_services.lock() {
        if registry.rust_provider_binding(SERVICE, SERVICE).is_some() {
            let _ = registry.emit_rust(SERVICE, SERVICE, "outputDeviceFallback", &json!({
                "previousDeviceId": previous_device_id,
            }));
        }
    };
}
