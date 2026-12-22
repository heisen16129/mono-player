use super::{
    gateway::Binding,
    lifecycle::Lifecycle,
    remote::{
        builtin,
        native::{CallContext, Method, Methods},
        registry::{Policies, Registry},
    },
    repository::Catalog,
};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::{AppHandle, Manager};

pub(crate) const SERVICE: &str = "mono.window-host-service";

const METHODS: &[(&str, &[&str])] = &[
    ("mainWindowIsMaximized", &["desktop.window.read"]),
    ("minimizeMainWindow", &["desktop.window.control"]),
    ("toggleMainWindowMaximize", &["desktop.window.control"]),
    ("closeMainWindow", &["system.main.exit", "system.tray.hide"]),
    ("exitApp", &["system.main.exit"]),
];

pub(crate) fn mount(
    app: &AppHandle,
    db: &impl Catalog,
    lifecycle: &mut Lifecycle,
    registry: &mut Registry,
) -> Result<Binding> {
    let contract: Value = serde_json::from_slice(include_bytes!(
        "../../../../packages/plugin-contracts/src/window-remote.json"
    ))
    .expect("compiled window service contract");
    let policies: Policies = [(
        SERVICE.into(),
        METHODS
            .iter()
            .map(|&(name, grants)| {
                (
                    name.into(),
                    std::iter::once("services.call")
                        .chain(grants.iter().copied())
                        .map(str::to_owned)
                        .collect(),
                )
            })
            .collect(),
    )]
    .into();
    let methods: Methods = [(
        SERVICE.into(),
        METHODS
            .iter()
            .map(|&(name, _)| {
                let app = app.clone();
                let method: Method = Arc::new(move |_, context| dispatch(&app, name, context));
                (name.into(), method)
            })
            .collect(),
    )]
    .into();
    builtin::mount(
        db,
        lifecycle,
        registry,
        include_bytes!("package.json"),
        &json!([contract]),
        &policies,
        &Default::default(),
        methods,
    )
}

fn dispatch(app: &AppHandle, method: &str, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    if method == "exitApp" {
        return exit_app(app, context);
    }
    let unavailable =
        || HostError::new(ErrorCode::ServiceUnavailable, "Main window is unavailable");
    let window = app.get_webview_window("main").ok_or_else(unavailable)?;
    let failure = |_: tauri::Error| {
        HostError::new(ErrorCode::ServiceUnavailable, "Cannot operate main window")
    };
    match method {
        "mainWindowIsMaximized" => window.is_maximized().map(Value::Bool).map_err(failure),
        "minimizeMainWindow" => window.minimize().map(|_| Value::Null).map_err(failure),
        "toggleMainWindowMaximize" => {
            let maximized = window.is_maximized().map_err(failure)?;
            context.check()?;
            let result = if maximized {
                window.unmaximize()
            } else {
                window.maximize()
            };
            result.map(|_| Value::Null).map_err(failure)
        }
        "closeMainWindow" => {
            let settings = super::settings_remote::persistence::read(app)
                .map_err(|error| HostError::new(ErrorCode::ServiceUnavailable, error))?
                .unwrap_or_default();
            context.check()?;
            if settings["closeAction"] == "tray" {
                let response = super::desktop_remote::tray::hide_main_window_to_tray(app.clone());
                if response.code != 1 {
                    return Err(HostError::new(
                        ErrorCode::ServiceUnavailable,
                        response.message,
                    ));
                }
            } else {
                return exit_app(app, context);
            }
            Ok(Value::Null)
        }
        _ => Err(HostError::new(ErrorCode::NotFound, "Unknown window method")),
    }
}

fn exit_app(app: &AppHandle, context: &CallContext<'_>) -> Result<Value> {
    context.check()?;
    super::desktop_remote::tray::exit_app(app.clone());
    Ok(Value::Null)
}
