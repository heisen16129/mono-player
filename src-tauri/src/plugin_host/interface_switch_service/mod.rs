use crate::models::plugin_host::{
    DesiredState, ErrorCode, HostError, PackageSlotKind, PackageSlotView, Result, Runtime,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tauri::Manager;

use super::{
    commands::HostState,
    gateway::Binding,
    lifecycle::Lifecycle,
    manifest::Trust,
    remote::{
        native::{CallContext, Method, Methods},
        registry::{Policies, Registry},
    },
    repository,
    storage::application::store,
};

const ID: &str = "mono.interface-switch-host-service";
const KEY: &str = "homepage.selection";
const EVENT: &str = "homepageChanged";
static CHANGES: Mutex<()> = Mutex::new(());
const METHODS: &[&str] = &[
    "getState",
    "setHomepage",
    "toggleHomepage",
    "restoreDefaultHomepage",
    "migrateHomepage",
];

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Homepage {
    plugin_id: String,
    slot_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    module_id: Option<String>,
}

#[derive(Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct HomepageState {
    revision: u64,
    current: Option<Homepage>,
    previous: Option<Homepage>,
}

fn unavailable() -> HostError {
    HostError::new(
        ErrorCode::ServiceUnavailable,
        "Homepage management is unavailable",
    )
}

fn storage_error(error: impl ToString) -> HostError {
    HostError::new(ErrorCode::Internal, error.to_string())
}

fn valid_homepage(
    db: &impl repository::Catalog,
    target: &Homepage,
    revision: Option<&str>,
) -> Result<bool> {
    let Some(package) = repository::get(db, &target.plugin_id)? else {
        return Ok(false);
    };
    Ok(package.trust != Trust::Builtin
        && package.desired == DesiredState::Enabled
        && package.data_version == package.manifest.data_version
        && package
            .grants
            .iter()
            .any(|grant| grant == "runtime.ui.execute")
        && revision.is_none_or(|revision| package.revision == revision)
        && package.manifest.modules.iter().any(|module| {
            module.runtime == Runtime::Client
                && target.module_id.as_deref().is_none_or(|id| module.id == id)
                && module.ui_slots.iter().any(|slot| {
                    slot.id == target.slot_id
                        && slot.slot == "shell.home-layout"
                        && slot.kind == PackageSlotKind::Keyed
                        && slot.key.as_deref() == Some("home")
                        && slot.view == PackageSlotView::Page
                        && slot.requires_background != Some(true)
                })
        }))
}

fn decode_state(value: Option<&Value>) -> std::result::Result<HomepageState, String> {
    value
        .map(|value| serde_json::from_value(value.clone()).map_err(|error| error.to_string()))
        .unwrap_or_else(|| Ok(HomepageState::default()))
}

fn decode_homepage(value: &Value) -> Result<Option<Homepage>> {
    serde_json::from_value(value.clone()).map_err(|_| HostError::invalid("Invalid homepage target"))
}

fn available_homepage(
    db: &impl repository::Catalog,
    target: Option<Homepage>,
) -> Result<Option<Homepage>> {
    match target {
        Some(target) if valid_homepage(db, &target, None)? => Ok(Some(target)),
        _ => Ok(None),
    }
}

fn dispatch(
    app: &tauri::AppHandle,
    method: &str,
    params: Value,
    context: &CallContext<'_>,
) -> Result<Value> {
    context.check()?;
    if context.access.consumer_binding.plugin_id != "mono.content" {
        return Err(HostError::new(
            ErrorCode::PermissionDenied,
            "Only Mono content can manage homepages",
        ));
    }
    if method == "getState" {
        let value = store::read_value(app, KEY).map_err(storage_error)?;
        return serde_json::to_value(decode_state(value.as_ref()).map_err(storage_error)?)
            .map_err(storage_error);
    }

    // Publish revisions in the same order as the commits, including across windows.
    let _change = CHANGES.lock().map_err(storage_error)?;
    context.check()?;
    let host = app.state::<HostState>();
    let db = host.domains.as_ref().ok_or_else(unavailable)?;
    let target = if matches!(method, "setHomepage" | "toggleHomepage") {
        let mut target = decode_homepage(&params["target"])?
            .ok_or_else(|| HostError::invalid("Missing homepage target"))?;
        if !valid_homepage(db, &target, params["packageRevision"].as_str())? {
            return Err(HostError::invalid(
                "The plugin homepage is unavailable or has changed",
            ));
        }
        // A choice keeps its identity when older saved records omit the Client module ID.
        target.module_id = None;
        Some(target)
    } else {
        None
    };
    let migrated = if method == "migrateHomepage" {
        Some((
            available_homepage(db, decode_homepage(&params["current"])?)?,
            available_homepage(db, decode_homepage(&params["previous"])?)?,
        ))
    } else {
        None
    };

    let (snapshot, changed) = store::update_values(app, |values| {
        let initial = decode_state(values.get(KEY))?;
        let mut next = initial.clone();
        if let Some(target) = target {
            let already_selected = initial.current.as_ref().is_some_and(|current| {
                current.plugin_id == target.plugin_id && current.slot_id == target.slot_id
            });
            if already_selected && method == "toggleHomepage" {
                next.current = available_homepage(db, initial.previous.clone())
                    .map_err(|error| error.message)?;
                next.previous = None;
            } else if !already_selected {
                next.current = Some(target);
                next.previous = available_homepage(db, initial.current.clone())
                    .map_err(|error| error.message)?;
            }
        } else if let Some((current, previous)) = migrated {
            if !values.contains_key(KEY) {
                next.current = current;
                next.previous = previous.filter(|previous| {
                    next.current.as_ref().is_some_and(|current| {
                        current.plugin_id != previous.plugin_id
                            || current.slot_id != previous.slot_id
                    })
                });
            }
        } else if initial.current.as_ref().is_some_and(|current| {
            params["expectedPluginId"]
                .as_str()
                .is_none_or(|id| id == current.plugin_id)
        }) {
            next.current = None;
            next.previous = None;
        }
        let changed = next != initial || !values.contains_key(KEY);
        if changed {
            next.revision += 1;
            values.insert(
                KEY.into(),
                serde_json::to_value(&next).map_err(|error| error.to_string())?,
            );
        }
        Ok((next, changed))
    })
    .map_err(storage_error)?;
    let result = serde_json::to_value(snapshot).map_err(storage_error)?;
    if changed {
        if let Ok(mut registry) = host.remote_services.lock() {
            let _ = registry.emit_latest_rust(ID, ID, EVENT, &result);
        }
    }
    Ok(result)
}

fn contract() -> Value {
    let id = json!({"type":"string","minLength":1,"maxLength":128});
    let homepage = json!({
        "type":["object","null"], "properties":{"pluginId":id,"slotId":id,"moduleId":id},
        "required":["pluginId","slotId"], "additionalProperties":false
    });
    let selection = json!({
        "type":"object", "properties":{"current":homepage,"previous":homepage},
        "required":["current","previous"], "additionalProperties":false
    });
    let state = json!({
        "type":"object", "properties":{"revision":{"type":"integer","minimum":0},"current":homepage,"previous":homepage},
        "required":["revision","current","previous"], "additionalProperties":false
    });
    let switch = json!({
        "type":"object", "properties":{"target":homepage,"packageRevision":{"type":"string","minLength":1,"maxLength":128}},
        "required":["target","packageRevision"], "additionalProperties":false
    });
    json!([{"serviceId":ID,"version":"1.0.0","methods":{
        "getState":{"input":{"type":"object","additionalProperties":false},"output":state},
        "setHomepage":{"input":switch,"output":state},
        "toggleHomepage":{"input":switch,"output":state},
        "restoreDefaultHomepage":{"input":{"type":"object","properties":{"expectedPluginId":id},"additionalProperties":false},"output":state},
        "migrateHomepage":{"input":selection,"output":state}
    },"events":{(EVENT):state}}])
}

pub(crate) fn ensure(
    app: &tauri::AppHandle,
    db: &impl repository::Catalog,
    life: &mut Lifecycle,
    registry: &mut Registry,
) -> Result<Binding> {
    if let Some(binding) = registry.rust_provider_binding(ID, ID) {
        if life
            .authorize(&binding.plugin_id, &binding.instance_id, None)
            .is_ok()
        {
            return Ok(binding);
        }
    }
    let methods: Methods = [(
        ID.into(),
        METHODS
            .iter()
            .map(|&name| {
                let app = app.clone();
                let method: Method =
                    Arc::new(move |params, context| dispatch(&app, name, params, context));
                (name.into(), method)
            })
            .collect(),
    )]
    .into();
    let policies: Policies = [(
        ID.into(),
        METHODS
            .iter()
            .map(|&name| (name.into(), vec!["services.call".into()]))
            .collect(),
    )]
    .into();
    let events: Policies = [(
        ID.into(),
        [(EVENT.into(), vec!["services.subscribe".into()])].into(),
    )]
    .into();
    super::remote::builtin::mount(
        db,
        life,
        registry,
        include_bytes!("package.json"),
        &contract(),
        &policies,
        &events,
        methods,
    )
}
