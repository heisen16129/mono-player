//! Refresh authoritative compiled manifests before decoding stored package rows.
//! The database retains desired state, data version, settings and plugin data.
use crate::{models::plugin_host::{HostError,Manifest,Result},plugin_host::{self as host,manifest::{self,Trust}}};
use rusqlite::{params,Connection,OptionalExtension};
use sha2::{Digest,Sha256};

const SOURCES:&[&[u8]]=&[
 include_bytes!("../event_reporting/package.json"),
 // Retained only to decode older installed metadata; never mounted.
 include_bytes!("../log_reporting/package.json"),
 include_bytes!("../../local_ipc/package.json"),
];

fn compiled()->Result<Vec<(Manifest,String)>>{
 use host::builtins::BuiltinScope;
 let mut entries=host::builtins::entry_catalog(BuiltinScope::Application)?;
 // When a package supports both an application and auxiliary window, the
 // application manifest is the authoritative stored package identity.
 for scope in [BuiltinScope::Desktop,BuiltinScope::Tray]{
  for entry in host::builtins::entry_catalog(scope)?{
   if !entries.iter().any(|(manifest,_)|manifest.id==entry.0.id){entries.push(entry);}
  }
 }
 for entry in host::profile::native::catalog()?.into_iter().chain(host::desktop_services::catalog()?){
  if !entries.iter().any(|(manifest,_)|manifest.id==entry.0.id){entries.push(entry);}
 }
 for source in SOURCES{
  let manifest=manifest::parse(source,Trust::Builtin,env!("CARGO_PKG_VERSION"))?;
  if !entries.iter().any(|(existing,_)|existing.id==manifest.id){
   entries.push((manifest,format!("{:x}",Sha256::digest(source))));
  }
 }
 Ok(entries)
}

pub(super) fn refresh(db:&mut Connection)->Result<()> {
 let entries=compiled()?;
 let transaction=db.transaction().map_err(super::database_error)?;
 for (manifest,revision) in entries {
  // Deliberately read only the trusted row identity and existing grants, not
  // the obsolete manifest which may fail current validation.
  let Some(grants)=transaction.query_row("SELECT grants FROM plugin_host_packages WHERE id=?1 AND trust='builtin'", [&manifest.id], |row|row.get::<_,String>(0)).optional().map_err(super::database_error)? else{continue;};
  let mut grants:Vec<String>=serde_json::from_str(&grants).unwrap_or_default();
  grants.retain(|grant|manifest.permissions.contains(grant));
  let grants=serde_json::to_string(&grants).map_err(|_|HostError::invalid("Invalid stored builtin grants"))?;
  let raw=serde_json::to_string(&manifest).map_err(|_|HostError::invalid("Cannot serialize compiled manifest"))?;
  // Do not add grants here or rewrite third-party records. Normal compiled
  // lifecycle authorization grants currently declared permissions on mount.
  transaction.execute("UPDATE plugin_host_packages SET manifest=?1,revision=?2,grants=?3 WHERE id=?4 AND trust='builtin' AND (manifest!=?1 OR revision!=?2 OR grants!=?3)",params![raw,revision,grants,manifest.id]).map_err(super::database_error)?;
 }
 transaction.commit().map_err(super::database_error)
}


pub(super) fn retire_html_runtime(db: &mut Connection) -> Result<()> {
    use crate::plugin_host::manifest::is_retired_html_manifest;
    let tx = db.transaction().map_err(super::database_error)?;
    let retired = {
        let mut query = tx.prepare("SELECT id,manifest,trust,data_version FROM plugin_host_packages")
            .map_err(super::database_error)?;
        let rows = query.query_map([], |row| Ok((
            row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?, row.get::<_, u32>(3)?
        ))).map_err(super::database_error)?;
        let mut retired = Vec::new();
        for row in rows {
            let (id, raw, trust, data_version) = row.map_err(super::database_error)?;
            if serde_json::from_str(&raw).is_ok_and(|value| is_retired_html_manifest(&value)) {
                retired.push((id, trust, data_version));
            }
        }
        retired
    };
    for (id, trust, data_version) in retired {
        if let Some((builtin, revision)) = super::super::builtins::entry_catalog(super::super::builtins::BuiltinScope::Application)?.into_iter()
            .find(|(compiled,_)|trust=="builtin" && compiled.id==id) {
            let raw = serde_json::to_string(&builtin).map_err(|_| crate::models::plugin_host::HostError::invalid("Cannot serialize compiled Client"))?;
            tx.execute("UPDATE plugin_host_packages SET manifest=?1,revision=?2 WHERE id=?3 AND trust='builtin'",
                params![raw, revision, id]).map_err(super::database_error)?;
        } else {
            // Unregister the retired package only. Retain config/assets and the schema revision for a replacement Client.
            tx.execute("INSERT INTO plugin_host_retained_data(id,data_version) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET data_version=excluded.data_version",
                params![id, data_version]).map_err(super::database_error)?;
            tx.execute("DELETE FROM plugin_host_packages WHERE id=?1", [&id]).map_err(super::database_error)?;
        }
    }
    tx.commit().map_err(super::database_error)
}


#[cfg(test)]
mod tests{
 use super::*;
 #[test]
 fn refresh_compiled_manifest_repairs_old_tray_slots_and_retains_user_state(){
  let mut db=Connection::open_in_memory().unwrap();super::super::schema::initialize(&mut db).unwrap();
  let (current,revision)=compiled().unwrap().into_iter().find(|(m,_)|m.id=="mono.ui-settings").unwrap();
  let mut stale=serde_json::to_value(&current).unwrap();
  let slot=stale["modules"].as_array_mut().unwrap().iter_mut().find_map(|m|m["uiSlots"].as_array_mut()?.iter_mut().find(|s|s["slot"]=="tray.menu.items")).unwrap();
  slot.as_object_mut().unwrap().remove("action");
  let raw=serde_json::to_string(&stale).unwrap();
  assert!(manifest::parse(raw.as_bytes(),Trust::Builtin,env!("CARGO_PKG_VERSION")).is_err());
  let grants=serde_json::to_string(&vec!["services.call","obsolete-grant"]).unwrap();
  db.execute("INSERT INTO plugin_host_packages(id,manifest,revision,trust,desired,data_version,grants) VALUES(?1,?2,?3,'builtin','disabled',?4,?5)",params![current.id,raw,"a".repeat(64),current.data_version,grants]).unwrap();
  db.execute("INSERT INTO plugin_host_config(plugin_id,revision,value) VALUES(?1,12,?2)",params![&current.id,r#"{"fixture":true}"#]).unwrap();
  db.execute("INSERT INTO plugin_host_values(plugin_id,key,value) VALUES(?1,'fixture','42')",[&current.id]).unwrap();
  refresh(&mut db).unwrap();
  let actual=db.query_row("SELECT manifest,revision,trust,desired,data_version,grants FROM plugin_host_packages WHERE id=?1",[&current.id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?))).unwrap();
  let package=super::super::package::decode(actual).unwrap();
  assert_eq!(package.manifest,current);assert_eq!(package.revision,revision);
  assert_eq!(package.desired,crate::models::plugin_host::DesiredState::Disabled);assert_eq!(package.data_version,current.data_version);
  assert_eq!(package.grants,vec!["services.call"]);
  assert_eq!(db.query_row("SELECT revision FROM plugin_host_config WHERE plugin_id=?1",[&current.id],|r|r.get::<_,i64>(0)).unwrap(),12);
  assert_eq!(db.query_row("SELECT value FROM plugin_host_values WHERE plugin_id=?1",[&current.id],|r|r.get::<_,String>(0)).unwrap(),"42");
 }
}
