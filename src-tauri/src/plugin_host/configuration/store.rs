use super::schema::{defaults,validate_value,MAX_CONFIG};
use crate::models::plugin_host::config::ConfigSnapshot;


use serde_json::{Map,Value};

pub(crate) const MAX_REVISION:u64 = 9_007_199_254_740_991;

pub(crate) fn snapshot(schema:&crate::models::plugin_host::config::ConfigSchema,raw:Option<String>,package_revision:&str,revision:u64)->ConfigSnapshot{
    let fallback = defaults(schema);
    let mut value = fallback.clone();
    let mut valid = true;
    if let Some(raw) = raw {
        if raw.len() > MAX_CONFIG { valid = false; }
        else if let Ok(Value::Object(stored)) = serde_json::from_str::<Value>(&raw) {
            let merged:Map<String,Value> = schema.fields.keys().map(|key| (key.clone(),stored.get(key).unwrap_or(&fallback[key]).clone())).collect();
            let merged = Value::Object(merged);
            if validate_value(schema,&merged).is_ok() { value = merged; } else { valid = false; }
        } else { valid = false; }
    }
    ConfigSnapshot {package_revision:package_revision.into(),revision,value,valid}
}


