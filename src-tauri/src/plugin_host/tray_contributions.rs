use tauri::{AppHandle, Manager};

pub(crate) fn tray_items(app: &AppHandle) -> Vec<serde_json::Value> {
    let mut items = crate::plugin_host::wallpaper_backend::platform::tray_items(app);
    let state = app.state::<crate::plugin_host::commands::HostState>();
    for package in super::catalog_management::list(&state).unwrap_or_default() {
        if package.manifest.id != "mono.ui-settings"
            || package.desired != crate::models::plugin_host::DesiredState::Enabled { continue; }
        for spec in package.manifest.modules.iter().flat_map(|module| &module.ui_slots) {
            if spec.slot == "tray.menu.items" && spec.id == "settings"
                && spec.kind == crate::models::plugin_host::PackageSlotKind::List
                && spec.view == crate::models::plugin_host::PackageSlotView::Label {
                items.push(serde_json::json!({"pluginId":package.manifest.id,"action":spec.id,"label":spec.label,"order":spec.order.unwrap_or(100)}));
            }
        }
    }
    items.sort_by_key(|item| item["order"].as_i64());
    items
}

