//! Refresh compiled reporting metadata before stored manifests are decoded.
use crate::{models::plugin_host::Result,plugin_host::manifest::{self,Trust}};
use rusqlite::{params,Connection};
use sha2::{Digest,Sha256};

const SOURCES:[&[u8];2]=[
 include_bytes!("../event_reporting/package.json"),
 // Retained only to decode older installed metadata; never mounted.
 include_bytes!("../log_reporting/package.json"),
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
        if id == "mono.startup-ui" && trust == "builtin" {
            const SOURCE: &[u8] = include_bytes!("../../../../src/plugins/startup-ui/package.json");
            let builtin = manifest::parse_package(SOURCE, Trust::Builtin, env!("CARGO_PKG_VERSION"))?;
            let raw = serde_json::to_string(&builtin).map_err(|_| crate::models::plugin_host::HostError::invalid("Cannot serialize startup Client"))?;
            let revision = format!("{:x}", Sha256::digest(SOURCE));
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
