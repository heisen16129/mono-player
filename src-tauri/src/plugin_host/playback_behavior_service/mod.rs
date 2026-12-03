use super::{
    gateway::Binding,
    lifecycle::Lifecycle,
    remote::{
        native::Methods,
        registry::{Policies, Registry},
    },
};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde_json::{json, Value};
use tauri::Manager;
const SERVICE: &str = "mono.playback-behavior-service";
struct Snapshot(std::sync::Mutex<Value>);
fn select(value: &Value) -> Value {
    json!({"seamlessPlayback":value["seamlessPlayback"].as_bool().unwrap_or(false),"fadePlayback":value["fadePlayback"].as_bool().unwrap_or(false),"crossfadePlayback":value["crossfadePlayback"].as_bool().unwrap_or(false),"qualityFallback":value["qualityFallback"].as_str().unwrap_or("lower"),"onlinePlaybackFailureAction":value["onlinePlaybackFailureAction"].as_str().unwrap_or("pause")})
}
pub(crate) fn read(app: &tauri::AppHandle) -> Result<Value> {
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
pub(crate) fn saved(app: &tauri::AppHandle, value: &Value) {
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
        if let Some(host) = app.try_state::<super::commands::HostState>() {
            if let Ok(mut registry) = host.remote_services.lock() {
                let _ = registry.emit_latest_rust(SERVICE, SERVICE, "changed", &next);
            }
        }
    }
}
pub(crate) fn mount(
    app: &tauri::AppHandle,
    db: &impl super::repository::Catalog,
    life: &mut Lifecycle,
    registry: &mut Registry,
) -> Result<Binding> {
    if app.try_state::<Snapshot>().is_none() {
        app.manage(Snapshot(std::sync::Mutex::new(read(app)?)));
    }
    let spec: Value = serde_json::from_slice(include_bytes!(
        "../../../../packages/plugin-contracts/src/playback-behavior-remote.json"
    ))
    .expect("playback behavior contract");
    let policies: Policies = [(
        SERVICE.into(),
        [
            (
                "read".into(),
                vec!["services.call".into(), "settings.read".into()],
            ),
            (
                "update".into(),
                vec!["services.call".into(), "settings.write".into()],
            ),
        ]
        .into(),
    )]
    .into();
    let implementations: Methods = [(
        SERVICE.into(),
        ["read", "update"]
            .into_iter()
            .map(|method| {
                let app = app.clone();
                let handler: super::remote::native::Method =
                    std::sync::Arc::new(move |params, context| {
                        context.check()?;
                        if method == "update" {
                            crate::plugin_host::settings_remote::persistence::settings_patch(&app, &params)
                                .map_err(|e| HostError::new(ErrorCode::ServiceUnavailable, e))?;
                        }
                        let value = read(&app)?;
                        context.check()?;
                        Ok(value)
                    });
                (method.into(), handler)
            })
            .collect(),
    )]
    .into();
    let events: Policies = [(
        SERVICE.into(),
        [(
            "changed".into(),
            vec!["services.subscribe".into(), "settings.read".into()],
        )]
        .into(),
    )]
    .into();
    super::remote::builtin::mount(
        db,
        life,
        registry,
        include_bytes!("manifest.json"),
        &json!([spec]),
        &policies,
        &events,
        implementations,
    )
}

pub(crate) fn retry_order(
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
