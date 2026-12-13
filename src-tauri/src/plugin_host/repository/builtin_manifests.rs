//! Refresh compiled reporting metadata before stored manifests are decoded.
use crate::{models::plugin_host::Result,plugin_host::manifest::{self,Trust}};
use rusqlite::{params,Connection};
use sha2::{Digest,Sha256};

const SOURCES:[&[u8];2]=[
 include_bytes!("../event_reporting/manifest.json"),
 // Retained only to decode older installed metadata; never mounted.
 include_bytes!("../log_reporting/manifest.json"),
];

pub(super) fn refresh(db:&mut Connection)->Result<()> {
 let transaction=db.transaction().map_err(super::database_error)?;
 for source in SOURCES {
  let manifest=manifest::parse(source,Trust::Builtin,env!("CARGO_PKG_VERSION"))?;
  let revision=format!("{:x}",Sha256::digest(source));
  let raw=String::from_utf8_lossy(source);
  // Only replace compiled metadata. User configuration, data, grants and the
  // enabled/disabled choice are owned separately and must survive this refresh.
  transaction.execute("UPDATE plugin_host_packages SET manifest=?1,revision=?2 WHERE id=?3 AND trust='builtin' AND (manifest!=?1 OR revision!=?2)",params![raw.as_ref(),revision,manifest.id]).map_err(super::database_error)?;
 }
 transaction.commit().map_err(super::database_error)
}

#[cfg(test)]
mod tests {
 use super::*;
 #[test]
 fn outdated_reporting_manifests_are_replaced_without_resetting_user_state(){
  let mut db=Connection::open_in_memory().unwrap();
  super::super::schema::initialize(&mut db).unwrap();
  for (index,source) in SOURCES.into_iter().enumerate(){
   let mut old:serde_json::Value=serde_json::from_slice(source).unwrap();
   let id=old["id"].as_str().unwrap().to_owned();
   for (_,field) in old["configSchema"]["fields"].as_object_mut().unwrap(){
    if let Some(options)=field.as_object_mut().unwrap().remove("options"){
     field["enum"]=serde_json::Value::Array(options.as_array().unwrap().iter().map(|option|option["id"].clone()).collect());
    }
   }
   let desired=if index==0{"enabled"}else{"disabled"};
   db.execute("INSERT INTO plugin_host_packages VALUES(?1,?2,?3,'builtin',?4,1,'[]')",params![id,old.to_string(),"a".repeat(64),desired]).unwrap();
   db.execute("INSERT INTO plugin_host_config VALUES(?1,7,?2)",params![id,r#"{"recordingEnabled":false,"compression":"gzip"}"#]).unwrap();
  }
  refresh(&mut db).unwrap();refresh(&mut db).unwrap();
  for (index,source) in SOURCES.into_iter().enumerate(){
   let manifest=manifest::parse(source,Trust::Builtin,env!("CARGO_PKG_VERSION")).unwrap();
   let row=db.query_row("SELECT manifest,revision,trust,desired,data_version,grants FROM plugin_host_packages WHERE id=?1",[&manifest.id],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?))).unwrap();
   let stored=super::super::package::decode(row).unwrap();
   assert_eq!(stored.manifest,manifest);assert_eq!(stored.revision,format!("{:x}",Sha256::digest(source)));
   assert_eq!(stored.desired,if index==0{crate::models::plugin_host::DesiredState::Enabled}else{crate::models::plugin_host::DesiredState::Disabled});
   let config:(u64,String)=db.query_row("SELECT revision,value FROM plugin_host_config WHERE plugin_id=?1",[&manifest.id],|row|Ok((row.get(0)?,row.get(1)?))).unwrap();
   assert_eq!(config,(7,r#"{"recordingEnabled":false,"compression":"gzip"}"#.into()));
  }
 }
 #[test]
 fn refresh_does_not_install_plugins_or_replace_external_records(){
  let mut db=Connection::open_in_memory().unwrap();super::super::schema::initialize(&mut db).unwrap();
  refresh(&mut db).unwrap();
  assert_eq!(db.query_row("SELECT count(*) FROM plugin_host_packages",[],|row|row.get::<_,u32>(0)).unwrap(),0);
  db.execute("INSERT INTO plugin_host_packages VALUES('mono.event-reporting-host-service','{}','external','untrusted','disabled',1,'[]')",[]).unwrap();
  refresh(&mut db).unwrap();
  assert_eq!(db.query_row("SELECT manifest FROM plugin_host_packages",[],|row|row.get::<_,String>(0)).unwrap(),"{}");
 }
}
