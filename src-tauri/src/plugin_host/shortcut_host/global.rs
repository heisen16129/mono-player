use super::{storage_error, Result};
use serde_json::{json, Value};
use tauri::Emitter;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub(super) fn sync(app: &tauri::AppHandle, bindings: Vec<Value>, enabled: bool) -> Result<Value> {
    let manager = app.global_shortcut();
    manager.unregister_all().map_err(storage_error)?;
    let mut conflicts = Vec::new();
    let mut registered = Vec::new();
    for binding in bindings
        .into_iter()
        .filter(|binding| enabled && binding["global"] == true && binding["enabled"] != false)
    {
        let (Some(id), Some(shortcut)) = (binding["id"].as_str(), binding["shortcut"].as_str())
        else {
            continue;
        };
        let binding_id = id.to_owned();
        let shortcut_key = shortcut
            .replace("Meta+", "Super+")
            .replace("+Up", "+ArrowUp")
            .replace("+Down", "+ArrowDown")
            .replace("+Left", "+ArrowLeft")
            .replace("+Right", "+ArrowRight");
        match manager.on_shortcut(shortcut_key.as_str(), move |app, _, event| {
            if event.state() == ShortcutState::Pressed {
                let _ = app.emit("mono-global-shortcut", &binding_id);
            }
        }) {
            Ok(()) => registered.push(id.to_owned()),
            Err(error) => conflicts.push(format!("{shortcut}: {error}")),
        }
    }
    Ok(json!({ "registered": registered, "conflicts": conflicts }))
}
