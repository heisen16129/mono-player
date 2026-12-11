use serde_json::{Map, Value};
use tauri::{AppHandle, Manager};

static STORE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn read_store(app: &AppHandle) -> Result<Map<String, Value>, String> {
    let root=crate::paths::data(app.path()).map_err(|e|e.to_string())?;
    crate::plugin_host::storage::application::read_values(&root)
}
fn write_store(app: &AppHandle, values: &Map<String, Value>) -> Result<(), String> {
    let root=crate::paths::data(app.path()).map_err(|e|e.to_string())?;
    crate::plugin_host::storage::application::write_values(&root,values)
}

pub(crate) fn read_values(app: &AppHandle) -> Result<Map<String, Value>, String> {
    let _guard = STORE_LOCK.lock().map_err(|e| e.to_string())?;
    read_store(app)
}

pub(crate) fn update_values<T>(app: &AppHandle, update: impl FnOnce(&mut Map<String, Value>) -> Result<T, String>) -> Result<T, String> {
    update_with(app, update, |_, _| {})
}

pub(crate) fn update_with<T>(app: &AppHandle, update: impl FnOnce(&mut Map<String, Value>) -> Result<T, String>, committed: impl FnOnce(&T, &Map<String, Value>)) -> Result<T, String> {
    let _guard = STORE_LOCK.lock().map_err(|e| e.to_string())?;
    let mut values = read_store(app)?;
    let result = update(&mut values)?;
    write_store(app, &values)?;
    committed(&result, &values);
    Ok(result)
}

pub(crate) fn read_with<T>(app: &AppHandle, read: impl FnOnce(&dyn Fn() -> Result<Map<String, Value>, String>) -> Result<T, String>) -> Result<T, String> {
    let _guard = STORE_LOCK.lock().map_err(|e| e.to_string())?;
    read(&|| read_store(app))
}

pub(crate) fn read_value(app: &AppHandle, key: &str) -> crate::app_error::AppResult<Option<Value>> {
    Ok(read_with(app, |load| Ok(load()?.remove(key)))?)
}
