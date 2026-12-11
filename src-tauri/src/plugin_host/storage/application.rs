//! Host-owned, shared application domains. No plugin ID or disk path is accepted from clients.
use std::{collections::BTreeMap, path::Path};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub(crate) mod records;
pub(crate) mod store;

const APPLICATION_MAX_BYTES: usize = 2 * 1024 * 1024;
const FILE: &str = "application-domains.json";
type Tables = BTreeMap<String, BTreeMap<String, Value>>;
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Document { version:u8, domains:BTreeMap<String,Tables> }

fn address(key:&str)->(&str,&str,&str) {
    match key {
        "mono-player-settings" => ("player-settings","settings","global"),
        "mono-player-startup-bg" => ("theme","settings","startup-background"),
        "desktop-lyrics.appearance" => ("desktop-lyrics","settings","appearance"),
        "desktopLyrics.position" => ("desktop-lyrics","settings","position"),
        "lyrics.appearance" => ("lyrics-renderer","settings","appearance"),
        "lyrics-renderer.host" => ("lyrics-renderer","settings","selection"),
        "layout.libraryPanelWidth" => ("layout","settings","library-panel-width"),
        _ if key.starts_with("settings.namespace.") => ("plugin-settings","settings",&key[19..]),
        _ => match key.strip_prefix("lyrics.renderer.") {
            Some(id)=>("lyrics-renderer","configs",id),
            None=>("host-internal","values",key),
        },
    }
}
fn encode(values:&Map<String,Value>)->Document {
    let mut document=Document {version:1,..Document::default()};
    for (key,value) in values {
        let (domain,table,key)=address(key);
        document.domains.entry(domain.into()).or_default().entry(table.into()).or_default().insert(key.into(),value.clone());
    }
    document
}
fn decode(document:Document)->Result<Map<String,Value>,String> {
    if document.version!=1 {return Err("Unsupported application domain version".into());}
    let mut values=Map::new();
    for (domain,tables) in document.domains {for (table,records) in tables {for (key,value) in records {
        let record_key=match (domain.as_str(),table.as_str(),key.as_str()) {
            ("player-settings","settings","global")=>"mono-player-settings".into(),
            ("theme","settings","startup-background")=>"mono-player-startup-bg".into(),
            ("desktop-lyrics","settings","appearance")=>"desktop-lyrics.appearance".into(),
            ("desktop-lyrics","settings","position")=>"desktopLyrics.position".into(),
            ("lyrics-renderer","settings","appearance")=>"lyrics.appearance".into(),
            ("lyrics-renderer","settings","selection")=>"lyrics-renderer.host".into(),
            ("layout","settings","library-panel-width")=>"layout.libraryPanelWidth".into(),
            ("lyrics-renderer","configs",id)=>format!("lyrics.renderer.{id}"),
            ("plugin-settings","settings",key)=>format!("settings.namespace.{key}"),
            ("host-internal","values",key) if address(key).0=="host-internal"=>key.into(),
            _=>return Err("Invalid application domain record".into()),
        };
        if values.insert(record_key,value).is_some(){return Err("Duplicate application domain record".into());}
    }}}
    Ok(values)
}
// The caller holds application::store::STORE_LOCK. Startup and all windows share this same lock.
pub(crate) fn read_values(root:&Path)->Result<Map<String,Value>,String> {
    crate::plugin_host::storage_files::TaskFiles::new(root.to_path_buf()).map_err(|e|e.to_string())?;
    let path=root.join(FILE);
    if let Some(document)=super::json::read_file::<Document>(root,&path,Some(APPLICATION_MAX_BYTES)).map_err(|e|e.message)? {return decode(document);}
    Ok(Map::new())
}
pub(crate) fn write_values(root:&Path,values:&Map<String,Value>)->Result<(),String> {
    super::json::write_file(root,&root.join(FILE),&encode(values),Some(APPLICATION_MAX_BYTES)).map_err(|e|e.message)
}
