use serde_json::{Map, Value};
use tauri::{AppHandle, Manager};
use crate::{models::{sqlite_domain::Owner,storage_memory::{MemoryDomain,MemorySlot}},plugin_host::{storage::{domain::Domains,sqlite::Control},requests::Deadline}};

pub(crate) fn read(app: &AppHandle) -> Result<Option<Value>, String> {
    crate::plugin_host::storage::application::store::read_with(app, |load| {
        let value = if let Some(domains) = app.try_state::<Domains>() {
            domains.cached(Owner::Host,MemorySlot::Settings,Value::Null,&Control::new(Deadline::after(std::time::Duration::from_secs(5))),||load().map(|mut values|values.remove(super::normalize::KEY)).map_err(|message|crate::models::plugin_host::HostError::new(crate::models::plugin_host::ErrorCode::ServiceUnavailable,message))).map_err(|error|error.message)?
        } else { load()?.remove(super::normalize::KEY) };
        let mut settings = super::normalize::normalize(value.unwrap_or(Value::Null));
        let mut values = Map::new();
        values.insert(super::normalize::KEY.into(), settings.clone());
        crate::plugin_host::library_remote::library_directories::apply_settings(app, &values, &mut settings)?;
        Ok(Some(settings))
    })
}

pub(crate) fn settings_patch(app: &AppHandle, patch: &Value) -> Result<Value, String> {
    crate::plugin_host::storage::application::store::update_with(app, |values| {
        let saved_previous = values.get(super::normalize::KEY).cloned();
        let previous=super::normalize::normalize(values.get(super::normalize::KEY).cloned().unwrap_or(Value::Null));
        let mut next=previous.clone();
        super::merge_settings(&mut next,patch);
        let mut normalized=super::normalize::normalize(next);
        crate::plugin_host::library_remote::library_directories::apply_settings(app,values,&mut normalized)?;
        let limit_changed = previous["audioCacheMaxMb"] != normalized["audioCacheMaxMb"];
        values.insert(super::normalize::KEY.into(),normalized.clone());
        Ok((normalized, saved_previous, limit_changed))
    }, |(settings, previous, limit_changed), values| {
        if *limit_changed {
            if let Err(error) = crate::plugin_host::cache_host_service::directory::schedule_cleanup(app, settings) {
                eprintln!("[cache] unable to schedule cleanup: {error}");
            }
            crate::plugin_host::cache_host_service::emit_changed(app);
        }
        saved_values(app, previous.clone(), values);
    }).map(|(value, _, _)| value)
}

fn saved_values(app:&AppHandle,previous:Option<Value>,values:&Map<String,Value>){
    super::saved(app,previous.as_ref(),values.get(super::normalize::KEY));
    if let Some(value)=values.get(super::normalize::KEY){crate::plugin_host::playback_remote::behavior::saved(app,value);}
    if previous.as_ref()==values.get(super::normalize::KEY){return;}
    if let Some(domains)=app.try_state::<Domains>(){
        if let Err(error)=domains.invalidate_memory(Owner::Host,MemoryDomain::Settings){eprintln!("[settings] memory invalidation failed: {error}");}
    }
    let cover_source = |settings: Option<&Value>| settings.is_some_and(|value| value["trackListCoverSource"] == "original");
    if cover_source(previous.as_ref()) != cover_source(values.get(super::normalize::KEY)) {
        crate::plugin_host::library_remote::emit(app, "changed", &Value::Null);
        crate::plugin_host::playback_queue_service::emit(app);
        crate::plugin_host::favorite_host_service::emit_changed(app);
        crate::plugin_host::playlist_host_service::emit_changed(app);
    }
}
