use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

const SERVICE: &str = "mono.plugin-manager-host-service";

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Action {
    List,
    Install { path: String },
    Enable { id: String, grants: Vec<String>, grant_all: bool },
    Disable { id: String },
    Uninstall { id: String },
}

pub(super) fn dispatch(app: &AppHandle, action: Action) -> Result<Value, String> {
    let call = |method, params| super::services::call(app, SERVICE, method, params).map_err(|error| error.message);
    let packages = || call("listPackages", json!({}));
    let package = |id: &str| -> Result<Value, String> {
        packages()?.as_array().into_iter().flatten()
            .find(|item| item["manifest"]["id"].as_str() == Some(id))
            .cloned().ok_or_else(|| format!("Plugin {id} is not installed"))
    };

    match action {
        Action::List => packages(),
        Action::Install { path } => {
            if !std::path::Path::new(&path).is_absolute() {
                return Err("Plugin package path must be absolute".into());
            }
            call("install", json!({"path":path}))
        }
        Action::Enable { id, grants, grant_all } => {
            let item = package(&id)?;
            require_external(&item)?;
            let requested = item["manifest"]["permissions"].as_array().ok_or("Invalid plugin permissions")?;
            let permissions = if grant_all {
                if !grants.is_empty() { return Err("Use either --grant-all or --grant".into()); }
                requested.clone()
            } else {
                if grants.is_empty() && !requested.is_empty() {
                    let names = requested.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", ");
                    return Err(format!("Requested permissions: {names}. Specify --grant PERMISSION for each grant, or --grant-all."));
                }
                grants.into_iter().map(Value::String).collect()
            };
            if permissions.iter().any(|permission| !requested.contains(permission)) {
                return Err("Cannot grant permissions that the plugin does not declare".into());
            }
            if item["manifest"]["modules"].as_array().into_iter().flatten().any(|module| module["runtime"] == "node") {
                let state = app.state::<crate::plugin_host::commands::HostState>();
                let life = state.lifecycle.lock().map_err(|_| "Plugin lifecycle is unavailable")?;
                crate::plugin_host::node_runtime::lifecycle::lease(&life).map_err(|_| "The current CLI profile does not provide the Node runtime")?;
            }
            call("authorize", json!({"pluginId":id,"revision":item["revision"],"permissions":permissions}))?;
            Ok(json!({"pluginId":id,"enabled":true}))
        }
        Action::Disable { id } => {
            let item = package(&id)?;
            require_external(&item)?;
            call("disable", json!({"pluginId":id,"revision":item["revision"]}))?;
            Ok(json!({"pluginId":id,"enabled":false}))
        }
        Action::Uninstall { id } => {
            let item = package(&id)?;
            require_external(&item)?;
            call("uninstall", json!({"pluginId":id,"revision":item["revision"]}))
        }
    }
}

fn require_external(package: &Value) -> Result<(), String> {
    if package["trust"] == "builtin" { return Err("Builtin plugins are managed through profiles".into()); }
    Ok(())
}
