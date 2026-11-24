use crate::models::plugin_host::{ErrorCode, HostError, Request, Result};
use rusqlite::params;
use super::sqlite::Session;
use serde_json::{json, Value};

const MAX_VALUE: usize = 16 * 1024;
pub(super) fn conflict() -> HostError { HostError::new(ErrorCode::Conflict, "Storage revision changed or quota exceeded") }
pub(super) fn name(value: &Value, field: &str, max: usize) -> Result<String> {
    let text = value.get(field).and_then(Value::as_str).ok_or_else(|| HostError::invalid("Missing storage name"))?;
    if text.is_empty() || text.len() > max || !text.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)) { return Err(HostError::invalid("Invalid storage name")); }
    Ok(text.into())
}
fn record(key: &str, raw: String, revision: i64, updated_at: i64) -> Result<Value> {
    let value: Value = serde_json::from_str(&raw).map_err(|_| HostError::invalid("Invalid stored JSON"))?;
    Ok(json!({"key":key,"value":value,"revision":revision,"updatedAt":updated_at}))
}
fn current(db: &Session<'_>, plugin: &str) -> Result<i64> {
    Ok(db.optional("SELECT revision FROM plugin_host_storage_clock WHERE plugin_id=?1", [plugin], |r| r.get(0))?.unwrap_or(0))
}
pub(super) fn expected(input: &Value, existing: Option<i64>) -> Result<()> {
    if let Some(value) = input.get("expectedRevision") {
        let wanted = if value.is_null() { None } else { Some(value.as_i64().filter(|n| *n > 0 && *n <= 9_007_199_254_740_991).ok_or_else(|| HostError::invalid("Invalid revision"))?) };
        if wanted != existing { return Err(conflict()); }
    }
    Ok(())
}

pub(super) fn validate(request: &Request) -> Result<(String, String)> {
    let operation = request.method.strip_prefix("storage.kv.").unwrap_or("");
    let fields: &[&str] = match operation {
        "get" => &["collection","key"], "set" => &["collection","key","value","expectedRevision"],
        "delete" => &["collection","key","expectedRevision"], "list" => &["collection","cursor","limit"],
        "changes" => &["collection","since"], _ => return Err(HostError::new(ErrorCode::NotFound,"Unknown storage operation")),
    };
    let input = &request.params;
    if !input.as_object().is_some_and(|o| o.keys().all(|k| fields.contains(&k.as_str()))) { return Err(HostError::invalid("Invalid storage parameters")); }
    let collection = name(input,"collection",64)?;
    Ok((operation.into(), collection))
}

pub(super) fn dispatch(db: &Session<'_>, plugin: &str, request: &Request) -> Result<Value> {
    let (operation, collection) = validate(request)?;
    let operation = operation.as_str();
    let input = &request.params;
    match operation {
        "get" => {
            let key = name(input,"key",128)?;
            let row = db.optional("SELECT value,revision,updated_at FROM plugin_host_records WHERE plugin_id=?1 AND collection=?2 AND key=?3",params![plugin,collection,key],|r|Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,i64>(2)?)))?;
            match row { Some((raw,rev,time)) => record(&key,raw,rev,time), None => Ok(Value::Null) }
        },
        "set" | "delete" => {
            let key = name(input,"key",128)?;
            let allowance:(i64,i64,i64)=db.optional("SELECT extra_keys,extra_bytes,extra_value FROM plugin_host_storage_allowance WHERE plugin_id=?1",[plugin],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?)))?.unwrap_or((0,0,0));
            let raw = if operation == "set" { let value=input.get("value").ok_or_else(||HostError::invalid("Missing storage value"))?; let raw=serde_json::to_string(value).map_err(|_|HostError::invalid("Invalid JSON"))?; if raw.len()>MAX_VALUE+allowance.2 as usize { return Err(HostError::invalid("Value exceeds size limit")); } Some(raw) } else { None };
            let tx = db;
            let previous = tx.optional("SELECT revision,length(CAST(value AS BLOB)) FROM plugin_host_records WHERE plugin_id=?1 AND collection=?2 AND key=?3",params![plugin,collection,key],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,i64>(1)?)))?;
            expected(input,previous.map(|p|p.0))?;
            if operation == "delete" && previous.is_none() { return Ok(json!({"removed":false})); }
            if let Some(raw) = &raw {
                let (count,total):(i64,i64)=tx.one("SELECT COUNT(*),COALESCE(SUM(length(CAST(value AS BLOB))),0) FROM plugin_host_records WHERE plugin_id=?1",[plugin],|r|Ok((r.get(0)?,r.get(1)?)))?;
                if (previous.is_none() && count>=256+allowance.0) || total-previous.map(|p|p.1).unwrap_or(0)+raw.len() as i64>1024*1024+allowance.1 {return Err(conflict());}
            }
            let revision=current(&tx,plugin)?.checked_add(1).filter(|n|*n<=9_007_199_254_740_991).ok_or_else(conflict)?;
            let updated=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|_|HostError::invalid("Clock unavailable"))?.as_millis() as i64;
            let result=if let Some(raw)=raw {
                tx.execute("INSERT INTO plugin_host_records(plugin_id,collection,key,value,revision,updated_at) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(plugin_id,collection,key) DO UPDATE SET value=excluded.value,revision=excluded.revision,updated_at=excluded.updated_at",params![plugin,collection,key,raw,revision,updated])?;
                record(&key,raw,revision,updated)?
            } else {
                tx.execute("DELETE FROM plugin_host_records WHERE plugin_id=?1 AND collection=?2 AND key=?3",params![plugin,collection,key])?;
                json!({"removed":true})
            };
            tx.execute("INSERT INTO plugin_host_storage_clock(plugin_id,revision) VALUES(?1,?2) ON CONFLICT(plugin_id) DO UPDATE SET revision=excluded.revision",params![plugin,revision])?;
            tx.execute("INSERT INTO plugin_host_storage_changes(plugin_id,revision,collection,key,kind) VALUES(?1,?2,?3,?4,?5)",params![plugin,revision,collection,key,operation])?;
            tx.execute("DELETE FROM plugin_host_storage_changes WHERE plugin_id=?1 AND revision<=?2",params![plugin,revision-256])?;
            Ok(result)
        },
        "list" => {
            let cursor=match input.get("cursor") {None=>String::new(),Some(_)=>name(input,"cursor",128)?};
            let limit=match input.get("limit") {None=>32,Some(v)=>v.as_i64().filter(|n|(1..=64).contains(n)).ok_or_else(||HostError::invalid("Invalid page size"))?};
            let rows=db.query("SELECT key,value,revision,updated_at FROM plugin_host_records WHERE plugin_id=?1 AND collection=?2 AND key>?3 ORDER BY key LIMIT ?4",params![plugin,collection,cursor,limit+1],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,i64>(2)?,r.get::<_,i64>(3)?)))?;
            let mut records=vec![];let mut bytes=0;let mut more=false;
            for row in rows {let(key,raw,rev,time)=row;let value=record(&key,raw,rev,time)?;let size=value.to_string().len();if records.len()>=limit as usize || bytes+size>48*1024 {more=true;break;} bytes+=size;records.push(value);}
            let next=if more {records.last().and_then(|v|v.get("key")).cloned().unwrap_or(Value::Null)}else{Value::Null};
            Ok(json!({"records":records,"nextCursor":next}))
        },
        "changes" => {
            let latest=current(db,plugin)?;
            let since=match input.get("since") {Some(Value::Null)=>return Ok(json!({"changes":[],"cursor":latest,"reset":false})),Some(v)=>v.as_i64().filter(|n|*n>=0 && *n<=latest).ok_or_else(||HostError::invalid("Invalid change cursor"))?,None=>return Err(HostError::invalid("Missing change cursor"))};
            if since < latest-256 {return Ok(json!({"changes":[],"cursor":latest,"reset":true}));}
            let rows=db.query("SELECT revision,collection,key,kind FROM plugin_host_storage_changes WHERE plugin_id=?1 AND revision>?2 ORDER BY revision LIMIT 64",params![plugin,since],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?)))?;
            let mut changes=vec![];let mut cursor=since;
            for row in rows {let(rev,group,key,kind)=row;cursor=rev;if group==collection {changes.push(json!({"key":key,"revision":rev,"kind":kind}));}}
            Ok(json!({"changes":changes,"cursor":cursor,"reset":false}))
        },
        _ => unreachable!(),
    }
}
