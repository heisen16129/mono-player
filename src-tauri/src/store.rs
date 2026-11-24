use crate::app_error::AppResult;
use serde_json::{Map, Value};
use tauri::{AppHandle, Manager};
use crate::{models::{sqlite_domain::Owner,storage_memory::{MemoryDomain,MemorySlot}},plugin_host::{storage::{domain::Domains,sqlite::Control},requests::Deadline}};

static STORE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn read_store(app: &AppHandle) -> Result<Map<String, Value>, String> {
    let root=app.path().app_data_dir().map_err(|e|e.to_string())?;
    crate::plugin_host::storage::application::read_values(&root)
}
fn write_store(app: &AppHandle, values: &Map<String, Value>) -> Result<(), String> {
    let root=app.path().app_data_dir().map_err(|e|e.to_string())?;
    crate::plugin_host::storage::application::write_values(&root,values)
}

pub(crate) fn read_values(app: &AppHandle) -> Result<Map<String, Value>, String> {
    let _guard = STORE_LOCK.lock().map_err(|e| e.to_string())?;
    read_store(app)
}

pub(crate) fn update_values<T>(app: &AppHandle, update: impl FnOnce(&mut Map<String, Value>) -> Result<T, String>) -> Result<T, String> {
    let _guard = STORE_LOCK.lock().map_err(|e| e.to_string())?;
    let mut values = read_store(app)?;
    let previous=cache_values(&values);
    let result = update(&mut values)?;
    write_store(app, &values)?;
    invalidate_saved(app,previous,&values);
    Ok(result)
}

pub(crate) fn read_value(app: &AppHandle, key: &str) -> AppResult<Option<Value>> {
    let _guard = STORE_LOCK.lock().map_err(|e| e.to_string())?;
    let value = if key==crate::settings::KEY {
        if let Some(domains)=app.try_state::<Domains>() {
            domains.cached(Owner::Host,MemorySlot::Settings,Value::Null,&Control::new(Deadline::after(std::time::Duration::from_secs(5))),||read_store(app).map(|mut values|values.remove(key)).map_err(|message|crate::models::plugin_host::HostError::new(crate::models::plugin_host::ErrorCode::ServiceUnavailable,message))).map_err(|error|error.message)?
        }else{read_store(app)?.remove(key)}
    }else{read_store(app)?.remove(key)};
    if key == crate::settings::KEY {
        let mut settings = crate::settings::normalize(value.unwrap_or(Value::Null));
        let mut values = Map::new();
        values.insert(key.into(), settings.clone());
        crate::library_directories::apply_settings(app, &values, &mut settings)?;
        Ok(Some(settings))
    } else { Ok(value) }
}

pub(crate) fn settings_patch(app: &AppHandle, patch: &Value) -> Result<Value, String> {
    let _guard = STORE_LOCK.lock().map_err(|e| e.to_string())?;
    let mut values = read_store(app)?;
    let cached_previous=cache_values(&values);
    let previous=crate::settings::normalize(values.get(crate::settings::KEY).cloned().unwrap_or(Value::Null));
    let mut next=previous.clone();
    crate::plugin_host::settings_remote::merge_settings(&mut next,patch);
    let mut normalized=crate::settings::normalize(next);
    crate::library_directories::apply_settings(app,&values,&mut normalized)?;
    if crate::player::cache_settings::changed(&previous,&normalized) {
        crate::player::cache_settings::apply(app,&normalized,true)?;
    }
    values.insert(crate::settings::KEY.into(),normalized.clone());
    write_store(app,&values)?;
    invalidate_saved(app,cached_previous,&values);
    Ok(normalized)
}

fn cache_values(values:&Map<String,Value>)->Option<Value>{values.get(crate::settings::KEY).cloned()}
fn invalidate_saved(app:&AppHandle,previous:Option<Value>,values:&Map<String,Value>){
    crate::plugin_host::settings_remote::saved(app,previous.as_ref(),values.get(crate::settings::KEY));
    if let Some(value)=values.get(crate::settings::KEY){crate::plugin_host::playback_behavior_service::saved(app,value);}
    if previous.as_ref()==values.get(crate::settings::KEY){return;}
    if let Some(domains)=app.try_state::<Domains>(){
        if let Err(error)=domains.invalidate_memory(Owner::Host,MemoryDomain::Settings){eprintln!("[settings] memory invalidation failed: {error}");}
    }
}
