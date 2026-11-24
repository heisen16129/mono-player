use rusqlite::Connection;
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use super::database_error;

pub(super) fn initialize(db:&mut Connection)->Result<()> {
    let tx=db.transaction().map_err(database_error)?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS plugin_host_meta(key TEXT PRIMARY KEY,value INTEGER NOT NULL);
        INSERT OR IGNORE INTO plugin_host_meta(key,value) VALUES('schema',9);").map_err(database_error)?;
    let version:i64=tx.query_row("SELECT value FROM plugin_host_meta WHERE key='schema'",[],|row|row.get(0)).map_err(database_error)?;
    if version!=9{return Err(HostError::new(ErrorCode::Unsupported,"Unsupported plugin host database schema"));}
    tx.execute_batch("CREATE TABLE IF NOT EXISTS plugin_host_packages (
            id TEXT PRIMARY KEY,manifest TEXT NOT NULL,revision TEXT NOT NULL,
            trust TEXT NOT NULL CHECK(trust IN ('builtin','trusted-external','untrusted')),
            desired TEXT NOT NULL CHECK(desired IN ('enabled','disabled')),
            data_version INTEGER NOT NULL,grants TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS plugin_host_retained_data(id TEXT PRIMARY KEY,data_version INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS plugin_host_values(plugin_id TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(plugin_id,key));
        CREATE TABLE IF NOT EXISTS plugin_host_config(plugin_id TEXT PRIMARY KEY,revision INTEGER NOT NULL,value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS plugin_host_media(id TEXT PRIMARY KEY,parent TEXT NOT NULL,nonce TEXT NOT NULL,download INTEGER NOT NULL CHECK(download IN (0,1)));
        CREATE TABLE IF NOT EXISTS plugin_host_records(plugin_id TEXT NOT NULL,collection TEXT NOT NULL,key TEXT NOT NULL,
            value TEXT NOT NULL,revision INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(plugin_id,collection,key));
        CREATE TABLE IF NOT EXISTS plugin_host_storage_clock(plugin_id TEXT PRIMARY KEY,revision INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS plugin_host_storage_changes(plugin_id TEXT NOT NULL,revision INTEGER NOT NULL,collection TEXT NOT NULL,
            key TEXT NOT NULL,kind TEXT NOT NULL,PRIMARY KEY(plugin_id,revision));
        CREATE TABLE IF NOT EXISTS plugin_host_storage_allowance(plugin_id TEXT PRIMARY KEY,extra_keys INTEGER NOT NULL,extra_bytes INTEGER NOT NULL,extra_value INTEGER NOT NULL);").map_err(database_error)?;
    tx.commit().map_err(database_error)
}


