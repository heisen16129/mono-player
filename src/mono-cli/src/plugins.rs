use serde_json::{json, Value};
use crate::{ipc::RemoteClient, location::Result};

const SERVICE: &str = "mono.plugin-manager-host-service";

use crate::command::PluginAction as Action;

pub(super) fn dispatch(app: &RemoteClient<'_>, action: Action) -> Result<Value> {
    let call = |method, params| app.call(SERVICE, method, params);
    let packages = || call("listPackages", json!({}));
    let package = |id: &str| -> Result<Value> {
        Ok(packages()?.as_array().into_iter().flatten()
            .find(|item| item["manifest"]["id"].as_str() == Some(id))
            .cloned().ok_or_else(|| format!("Plugin {id} is not installed"))?)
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
                    return Err(format!("Requested permissions: {names}. Specify --grant PERMISSION for each grant, or --grant-all.").into());
                }
                grants.into_iter().map(Value::String).collect()
            };
            if permissions.iter().any(|permission| !requested.contains(permission)) {
                return Err("Cannot grant permissions that the plugin does not declare".into());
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

fn require_external(package: &Value) -> Result<()> {
    if package["trust"] == "builtin" { return Err("Builtin plugins are managed through profiles".into()); }
    Ok(())
}
