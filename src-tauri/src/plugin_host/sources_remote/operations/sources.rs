use crate::{models::plugin_host::{HostError,Request,Result},plugin_host::{commands::HostState,requests::{authorized_all}}};
use serde_json::{Value,json};
use tauri::Manager;
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {capability:Kind}
#[derive(serde::Deserialize,Clone,Copy)]
#[serde(rename_all="camelCase")]
enum Kind {Music,Lyrics,Covers}
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let input:Input=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid source catalog parameters"))?;
    let host=app.state::<HostState>();authorized_all(&host.lifecycle,binding,&["sources.read"],||context.check())?;
    let mut providers=match input.capability{Kind::Music=>crate::plugin_host::remote::sources::catalog(&host,binding)?,Kind::Lyrics=>crate::plugin_host::remote::sources::lyrics_catalog(&host,binding)?,Kind::Covers=>{
        let mut providers=crate::plugin_host::remote::sources::lyrics_catalog(&host,binding)?;
        providers.extend(crate::plugin_host::remote::sources::catalog(&host,binding)?);
        let mut seen=std::collections::HashSet::new();
        providers.retain(|provider|seen.insert((provider["instanceId"].as_str().unwrap_or_default().to_owned(),provider["moduleId"].as_str().unwrap_or_default().to_owned())));
        providers
    }};
    let key = match input.capability {
        Kind::Music => Some("musicSearchProviderOrder"),
        Kind::Lyrics => Some("lyricsSearchProviderOrder"),
        Kind::Covers => None,
    };
    if let Some(key) = key {
        let settings = crate::plugin_host::settings_remote::persistence::read(app)
            .map_err(|_| HostError::invalid("Cannot read source priority"))?.unwrap_or_default();
        if let Some(order) = settings[key].as_array() {
            apply_priority(&mut providers, order);
        }
    }
    authorized_all(&host.lifecycle,binding,&["sources.read"],||{context.check()?;Ok(json!(providers))})
}

fn apply_priority(providers: &mut [Value], order: &[Value]) {
    providers.sort_by_key(|provider| order.iter().position(|id| id == &provider["pluginId"]).unwrap_or(usize::MAX));
}


















