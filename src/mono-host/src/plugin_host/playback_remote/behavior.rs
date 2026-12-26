use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde_json::{json, Value};
use super::emit;

struct Snapshot(std::sync::Mutex<Value>);
fn select(value: &Value) -> Value {
    json!({"seamlessPlayback":value["seamlessPlayback"].as_bool().unwrap_or(false),"fadePlayback":value["fadePlayback"].as_bool().unwrap_or(false),"crossfadePlayback":value["crossfadePlayback"].as_bool().unwrap_or(false),"qualityFallback":value["qualityFallback"].as_str().unwrap_or("lower"),"onlinePlaybackFailureAction":value["onlinePlaybackFailureAction"].as_str().unwrap_or("pause")})
}
pub fn read(app: &crate::context::HostContext) -> Result<Value> {
    if let Some(snapshot) = app.try_state::<Snapshot>() {
        return snapshot
            .0
            .lock()
            .map(|value| value.clone())
            .map_err(|_| HostError::new(ErrorCode::Internal, "Playback behavior unavailable"));
    }
    let value = crate::plugin_host::settings_remote::persistence::read(app)
        .map_err(|e| HostError::new(ErrorCode::ServiceUnavailable, e.to_string()))?
        .unwrap_or(Value::Null);
    Ok(select(&value))
}
pub fn saved(app: &crate::context::HostContext, value: &Value) {
    let Some(snapshot) = app.try_state::<Snapshot>() else {
        return;
    };
    let next = select(value);
    let changed = if let Ok(mut current) = snapshot.0.lock() {
        if *current == next {
            false
        } else {
            *current = next.clone();
            true
        }
    } else {
        false
    };
    if changed {
        emit(app, "behaviorChanged", &next);
    }
}
pub(super) fn initialize(app: &crate::context::HostContext) -> Result<()> {
    if app.try_state::<Snapshot>().is_none() {
        app.manage(Snapshot(std::sync::Mutex::new(read(app)?)));
    }
    Ok(())
}

pub(super) fn update(app: &crate::context::HostContext, patch: &Value) -> Result<Value> {
    crate::plugin_host::settings_remote::persistence::settings_patch(app, patch)
        .map_err(|error| HostError::new(ErrorCode::ServiceUnavailable, error))?;
    read(app)
}

pub fn retry_order(
    options: &[crate::models::plugin_host::music_provider::Quality],
    selected: &str,
    direction: &str,
) -> Vec<String> {
    let Some(index) = options.iter().position(|option| option.id == selected) else {
        return Vec::new();
    };
    let indices: Vec<usize> = match direction {
        "lower" => (0..index).rev().collect(),
        "higher" => (index + 1..options.len()).collect(),
        _ => Vec::new(),
    };
    indices
        .into_iter()
        .filter(|index| options[*index].available)
        .map(|index| options[index].id.clone())
        .collect()
}
