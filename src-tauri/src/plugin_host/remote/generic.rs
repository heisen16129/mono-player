//! User-approved generic Node RPC uses host grants and declared dependencies.
//! Provider metadata describes data; it never chooses platform access policy.
use super::{contract, registry::Policies};
use crate::models::plugin_host::{ErrorCode, HostError, Result, ServiceExport};
use serde_json::Value;

pub(crate) const CALL: &str = "services.call";
pub(crate) const SUBSCRIBE: &str = "services.subscribe";

pub(crate) fn policies(services: &Value, exports: &[ServiceExport]) -> Result<(Policies, Policies)> {
    let contracts = contract::methods(services, exports)?;
    let mut methods = Policies::new();
    let mut events = Policies::new();
    for service in services.as_array().unwrap() {
        let id = service["serviceId"].as_str().unwrap();
        if contracts[id].values().any(|method| method.kind != contract::Kind::Generic) {
            return Err(HostError::new(ErrorCode::Unsupported, "Platform source contracts require their dedicated adapter"));
        }
        methods.insert(id.into(), contracts[id].keys().map(|name| (name.clone(), vec![CALL.into()])).collect());
        let topics = contract::event_schemas(service)?;
        if !topics.is_empty() {
            events.insert(id.into(), topics.keys().map(|name| (name.clone(), vec![SUBSCRIBE.into()])).collect());
        }
    }
    Ok((methods, events))
}


