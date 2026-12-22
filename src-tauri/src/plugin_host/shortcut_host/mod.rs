use super::{
    commands::HostState,
    gateway::Binding,
    lifecycle::Lifecycle,
    remote::{
        native::{CallContext, Method, Methods},
        registry::{Policies, Registry},
        schema::Schema,
    },
    repository,
    storage::application::store,
};
use crate::models::plugin_host::{ErrorCode, HostError, Result, Runtime};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    sync::{Arc, Mutex},
};
use tauri::Manager;
mod global;

pub(crate) const SERVICE: &str = "mono.shortcut-host.service";
const KEY: &str = "shortcuts.bindings";
const METHODS: &[&str] = &[
    "registerAction",
    "unregisterAction",
    "listActions",
    "listBindings",
    "syncGlobalBindings",
    "saveBinding",
    "updateBindings",
    "removeBinding",
    "invokeBinding",
];

#[derive(Clone)]
struct Action {
    owner: Binding,
    module: String,
    lease: Option<super::remote::access::Access>,
    descriptor: Value,
    schema: Schema,
    frontend: bool,
}
type Actions = Mutex<BTreeMap<(String, String), Action>>;

fn denied() -> HostError {
    HostError::new(
        ErrorCode::PermissionDenied,
        "Shortcut operation is not authorized",
    )
}
fn unavailable() -> HostError {
    HostError::new(
        ErrorCode::ServiceUnavailable,
        "Shortcut action is unavailable",
    )
}
fn storage_error(error: impl ToString) -> HostError {
    HostError::new(ErrorCode::Internal, error.to_string())
}
fn name(params: &Value, key: &str) -> Result<String> {
    params[key]
        .as_str()
        .filter(|value| super::manifest::valid_name(value))
        .map(str::to_owned)
        .ok_or_else(|| HostError::invalid("Invalid shortcut identifier"))
}
fn target_method(params: &Value) -> Result<String> {
    params["method"]
        .as_str()
        .filter(|name| {
            name.len() <= 64
                && name.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
                && name
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
                && !matches!(*name, "constructor" | "prototype" | "then" | "toJSON")
        })
        .map(str::to_owned)
        .ok_or_else(|| HostError::invalid("Invalid shortcut method"))
}

fn bindings(values: &serde_json::Map<String, Value>, legacy: &[Value]) -> Vec<Value> {
    values
        .get(KEY)
        .and_then(Value::as_array)
        .map_or_else(|| legacy.to_vec(), Vec::clone)
}

fn legacy_bindings(app: &tauri::AppHandle) -> Result<Vec<Value>> {
    let settings = super::settings_remote::persistence::read(app)
        .map_err(storage_error)?
        .unwrap_or_default();
    Ok(settings["serviceShortcuts"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter_map(|(index, value)| {
            let mut binding = value.as_object()?.clone();
            binding.insert("id".into(), json!(format!("legacy-{index}")));
            Some(Value::Object(binding))
        })
        .collect())
}

fn read(app: &tauri::AppHandle) -> Result<Vec<Value>> {
    if let Some(value) = store::read_value(app, KEY).map_err(storage_error)? {
        return Ok(value.as_array().cloned().unwrap_or_default());
    }
    legacy_bindings(app)
}

fn dispatch(
    app: &tauri::AppHandle,
    actions: &Actions,
    method: &str,
    params: Value,
    context: &CallContext<'_>,
) -> Result<Value> {
    context.check()?;
    let caller = &context.access.consumer_binding;
    let state = app.state::<HostState>();
    if matches!(method, "registerAction" | "unregisterAction") {
        let id = name(&params, "id")?;
        let key = (caller.plugin_id.clone(), id.clone());
        let mut actions = actions.lock().map_err(|_| unavailable())?;
        actions.retain(|_, action| {
            action
                .lease
                .as_ref()
                .is_some_and(|lease| lease.check().is_ok())
        });
        if method == "unregisterAction" {
            if actions
                .get(&key)
                .is_some_and(|action| action.owner.instance_id != caller.instance_id)
            {
                return Err(denied());
            }
            actions.remove(&key);
            return Ok(Value::Null);
        }
        let service = name(&params, "serviceId")?;
        let target = target_method(&params)?;
        let db = state.domains.as_ref().ok_or_else(unavailable)?;
        let package = repository::get(db, &caller.plugin_id)?.ok_or_else(denied)?;
        let module = package
            .manifest
            .modules
            .iter()
            .find(|module| module.id == context.access.consumer_module)
            .ok_or_else(denied)?;
        if package.revision != caller.revision
            || !module
                .provides
                .iter()
                .any(|item| item.service_id == service)
        {
            return Err(denied());
        }
        let frontend = module.runtime == Runtime::Client;
        let (input, published) = if frontend {
            (
                params.get("input").cloned().unwrap_or_else(|| {
                    json!({"type":"object","additionalProperties":false})
                }),
                None,
            )
        } else {
            state
                .remote_services
                .lock()
                .map_err(|_| unavailable())?
                .shortcut_contract(caller, &context.access.consumer_module, &service, &target)?
        };
        let schema = Schema::parse(&input)
            .ok_or_else(|| HostError::invalid("Invalid shortcut input schema"))?;
        if actions.contains_key(&key) {
            return Err(HostError::new(
                ErrorCode::Conflict,
                "Shortcut action ID already registered",
            ));
        }
        let labels = ["label", "labelKey"]
            .into_iter()
            .filter_map(|field| {
                params[field]
                    .as_str()
                    .or_else(|| published.as_ref().and_then(|entry| entry[field].as_str()))
                    .filter(|text| {
                        !text.trim().is_empty()
                            && text.chars().count() <= 128
                            && !text.chars().any(char::is_control)
                    })
                    .map(|text| (field.to_owned(), json!(text)))
            })
            .collect::<serde_json::Map<_, _>>();
        let mut shortcut = serde_json::Map::from_iter([("id".into(), json!(id))]);
        shortcut.extend(labels);
        if let Some(icon) = params["icon"].as_str()
            .or_else(|| published.as_ref().and_then(|entry| entry["icon"].as_str()))
        {
            if !super::manifest::valid_name(icon) {
                return Err(HostError::invalid("Invalid shortcut icon"));
            }
            shortcut.insert("icon".into(), json!(icon));
        }
        if let Some(value) = params.get("iconUrl")
            .or_else(|| published.as_ref().and_then(|entry| entry.get("iconUrl")))
        {
            let url = value.as_str()
                .filter(|url| super::remote::contract::valid_shortcut_icon_url(url))
                .ok_or_else(|| HostError::invalid("Invalid shortcut icon URL"))?;
            shortcut.insert("iconUrl".into(), json!(url));
        }
        actions.insert(key, Action { owner: caller.clone(), module: context.access.consumer_module.clone(), lease: Some(context.access.clone()), schema, frontend,
            descriptor: json!({"pluginId":caller.plugin_id,"pluginName":package.manifest.name,"serviceId":service,
                "method":target,"input":input,"shortcut":shortcut}) });
        return Ok(json!({"instanceId": caller.instance_id}));
    }
    if caller.plugin_id != "mono.shortcuts" {
        return Err(denied());
    }
    if method == "listBindings" {
        return Ok(json!(read(app)?));
    }
    if method == "syncGlobalBindings" {
        return global::sync(app, read(app)?, params["enabled"].as_bool() == Some(true));
    }
    let mut actions = actions.lock().map_err(|_| unavailable())?;
    actions.retain(|_, action| {
        action
            .lease
            .as_ref()
            .is_some_and(|lease| lease.check().is_ok())
    });
    let mut catalog: BTreeMap<_, _> = actions
        .iter()
        .filter(|(_, action)| {
            action.frontend
                || state.remote_services.lock().is_ok_and(|registry| {
                    registry
                        .shortcut_contract(
                            &action.owner,
                            &action.module,
                            action.descriptor["serviceId"].as_str().unwrap_or_default(),
                            action.descriptor["method"].as_str().unwrap_or_default(),
                        )
                        .is_ok()
                })
        })
        .map(|(key, action)| (key.clone(), action.clone()))
        .collect();
    drop(actions);
    let native = state
        .remote_services
        .lock()
        .map_err(|_| unavailable())?
        .rust_shortcuts();
    let db = state.domains.as_ref().ok_or_else(unavailable)?;
    for (owner, module, mut descriptor) in native {
        let Some(package) = repository::get(db, &owner.plugin_id)? else {
            continue;
        };
        let key = (
            owner.plugin_id.clone(),
            name(&descriptor["shortcut"], "id")?,
        );
        let Some(schema) = Schema::parse(&descriptor["input"]) else {
            continue;
        };
        descriptor["pluginName"] = json!(package.manifest.name);
        catalog.entry(key).or_insert(Action {
            owner,
            module,
            lease: None,
            descriptor,
            schema,
            frontend: false,
        });
    }
    if method == "listActions" {
        return Ok(json!(catalog
            .values()
            .map(|action| {
                let mut descriptor = action.descriptor.clone();
                let input = &descriptor["input"];
                if input["type"] == "object"
                    && input["additionalProperties"] == false
                    && input["properties"].as_object().is_none_or(|properties| properties.is_empty())
                {
                    if let Some(fields) = descriptor.as_object_mut() {
                        fields.remove("input");
                    }
                }
                descriptor
            })
            .collect::<Vec<_>>()));
    }
    if method == "removeBinding" {
        let id = name(&params, "bindingId")?;
        let legacy = legacy_bindings(app)?;
        return store::update_values(app, |values| {
            context.check().map_err(|error| error.message)?;
            let mut list = bindings(values, &legacy);
            list.retain(|binding| binding["id"] != id);
            values.insert(KEY.into(), json!(list));
            Ok(json!(list))
        })
        .map_err(storage_error);
    }
    if matches!(method, "saveBinding" | "updateBindings") {
        let (add, remove) = if method == "saveBinding" {
            (vec![params], Vec::new())
        } else {
            let add = params["add"].as_array().ok_or_else(|| HostError::invalid("Missing bindings"))?;
            let remove = params["remove"].as_array().ok_or_else(|| HostError::invalid("Missing binding IDs"))?;
            (add.clone(), remove.clone())
        };
        let mut additions = Vec::new();
        for binding in add {
            let key = (name(&binding, "pluginId")?, name(&binding, "actionId")?);
            let action = catalog.get(&key).ok_or_else(unavailable)?;
            let args = binding.get("params").ok_or_else(|| HostError::invalid("Missing shortcut parameters"))?;
            if !action.schema.accepts(args) {
                return Err(HostError::invalid("Shortcut parameters do not match the method schema"));
            }
            let shortcut = binding["shortcut"].as_str().map(str::trim)
                .filter(|text| !text.is_empty() && text.len() <= 128 && !text.chars().any(char::is_control))
                .ok_or_else(|| HostError::invalid("Invalid shortcut"))?;
            let trigger = binding["trigger"].as_str().unwrap_or("keyboard");
            let mut mouse_parts = shortcut.rsplit('+');
            let valid_mouse = matches!(mouse_parts.next(), Some("middle" | "back" | "forward"))
                && mouse_parts.all(|part| matches!(part, "Ctrl" | "Alt" | "Shift" | "Meta"));
            if !matches!(trigger, "keyboard" | "double" | "hold" | "mouse")
                || (trigger == "mouse" && !valid_mouse) {
                return Err(HostError::invalid("Invalid shortcut trigger"));
            }
            additions.push(json!({"id":uuid::Uuid::new_v4().to_string(),"shortcut":shortcut,"pluginId":key.0,"actionId":key.1,
                "serviceId":action.descriptor["serviceId"],"method":action.descriptor["method"],"params":args,
                "trigger":trigger,"panelKey":binding["panelKey"],"enabled":binding["enabled"].as_bool().unwrap_or(true),
                "repeatWhileHeld":trigger == "hold" && binding["repeatWhileHeld"].as_bool().unwrap_or(false),
                "global":trigger == "keyboard" && shortcut.contains('+') && binding["global"].as_bool().unwrap_or(false)}));
        }
        let legacy = legacy_bindings(app)?;
        return store::update_values(app, |values| {
            context.check().map_err(|error| error.message)?;
            let mut list = bindings(values, &legacy);
            list.retain(|binding| !remove.contains(&binding["id"]));
            for addition in additions {
                let shortcut = addition["shortcut"].as_str().unwrap_or_default();
                let normalized = shortcut.to_lowercase();
                let trigger = addition["trigger"].as_str().unwrap_or("keyboard");
                if list.iter().any(|binding| binding["trigger"].as_str().unwrap_or("keyboard") == trigger
                    && binding["shortcut"].as_str().is_some_and(|s| s.to_lowercase() == normalized)) {
                    return Err(format!("Shortcut already assigned: {shortcut}"));
                }
                list.push(addition);
            }
            values.insert(KEY.into(), json!(list));
            Ok(json!(list))
        }).map_err(storage_error);
    }
    let binding = if method == "invokeBinding" {
        let id = name(&params, "bindingId")?;
        read(app)?
            .into_iter()
            .find(|binding| binding["id"] == id)
            .ok_or_else(unavailable)?
    } else {
        params
    };
    let key = if method == "invokeBinding" && binding["actionId"].is_null() {
        catalog
            .iter()
            .find(|(_, action)| {
                (action.descriptor["serviceId"] == binding["serviceId"]
                    || (binding["serviceId"] == "mono.playback-queue"
                        && action.descriptor["serviceId"] == "mono.playback-queue-host-service"))
                    && action.descriptor["method"] == binding["method"]
            })
            .map(|(key, _)| key.clone())
            .ok_or_else(unavailable)?
    } else {
        (name(&binding, "pluginId")?, name(&binding, "actionId")?)
    };
    let key = if key.0 == "mono.playback-queue" && matches!(key.1.as_str(), "next" | "previous") {
        ("mono.playback-queue-host-service".into(), key.1)
    } else {
        key
    };
    let key = if key.0 == "mono.desktop-lyrics-host-service" {
        ("mono.desktop-lyrics".into(), key.1)
    } else { key };
    let action = catalog.get(&key).ok_or_else(unavailable)?;
    let args = binding
        .get("params")
        .ok_or_else(|| HostError::invalid("Missing shortcut parameters"))?;
    let empty = json!({});
    let args = if binding["actionId"].is_null() && args.as_array().is_some_and(Vec::is_empty) {
        &empty
    } else {
        args
    };
    if !action.schema.accepts(args) {
        return Err(HostError::invalid(
            "Shortcut parameters do not match the method schema",
        ));
    }
    let owner = action.owner.clone();
    let service = name(&action.descriptor, "serviceId")?;
    let target = target_method(&action.descriptor)?;
    if action.frontend {
        return Ok(
            json!({"client": {"instanceId":owner.instance_id,"pluginId":owner.plugin_id,"actionId":key.1,"params":args}}),
        );
    }
    let access = {
        let life = state.lifecycle.lock().map_err(|_| unavailable())?;
        let registry = state.remote_services.lock().map_err(|_| unavailable())?;
        let access = registry.capture_shortcut(
            state.domains.as_ref().ok_or_else(unavailable)?,
            &life,
            caller,
            &context.access.consumer_module,
            &owner,
            &service,
            &target,
        )?;
        if access.binding.instance_id != owner.instance_id
            || access.binding.plugin_id != owner.plugin_id
        {
            return Err(unavailable());
        }
        access
    };
    let ticket = state
        .remote_calls
        .start(
            caller,
            &context.access.consumer_module,
            &uuid::Uuid::new_v4().to_string(),
            SERVICE,
        )?
        .inherit_cancellation(context.ticket);
    super::remote::invoke::call(
        &state,
        &access,
        args.clone(),
        context.deadline,
        &ticket,
        &Default::default(),
    )?;
    Ok(Value::Null)
}

pub(crate) fn mount(
    app: &tauri::AppHandle,
    db: &impl repository::Catalog,
    life: &mut Lifecycle,
    registry: &mut Registry,
) -> Result<Binding> {
    let actions = Arc::new(Actions::default());
    let methods: Methods = [(
        SERVICE.into(),
        METHODS
            .iter()
            .map(|&name| {
                let app = app.clone();
                let actions = actions.clone();
                let operation: Method = Arc::new(move |params, context| {
                    dispatch(&app, &actions, name, params, context)
                });
                (name.into(), operation)
            })
            .collect(),
    )]
    .into();
    let policies: Policies = [(
        SERVICE.into(),
        METHODS
            .iter()
            .map(|&name| (name.into(), vec!["services.call".into()]))
            .collect(),
    )]
    .into();
    let contracts: serde_json::Map<_, _> = METHODS
        .iter()
        .map(|&name| (name.into(), json!({"input":{"type":"object"},"output":{}})))
        .collect();
    let spec = json!([{"serviceId":SERVICE,"version":"1.0.0","methods":contracts}]);
    super::remote::builtin::mount(
        db,
        life,
        registry,
        include_bytes!("package.json"),
        &spec,
        &policies,
        &Default::default(),
        methods,
    )
}
