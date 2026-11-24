//! Shared bounded record semantics for JSON and host memory.
use super::collections::{validate,name,expected,conflict};
use crate::models::plugin_host::{HostError,Request,Result};
use serde::{Deserialize,Serialize};
use serde_json::{json,Value};
use std::collections::BTreeMap;
fn error(details:impl std::fmt::Display)->HostError{HostError::invalid(details.to_string())}
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(super) struct Document { pub(super) format_version:u8, pub(super) revision:i64, pub(super) records:BTreeMap<String,BTreeMap<String,Record>>, pub(super) changes:Vec<Change> }
impl Default for Document { fn default()->Self { Self {format_version:1,revision:0,records:BTreeMap::new(),changes:vec![]} } }
#[derive(Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(super) struct Record { pub(super) key:String, pub(super) value:Value, pub(super) revision:i64, pub(super) updated_at:i64 }
#[derive(Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Change { pub(super) collection:String, pub(super) key:String, pub(super) revision:i64, pub(super) kind:String }
pub(super) fn dispatch(document:&mut Document,request:&Request)->Result<Value>{
 let(operation,collection)=validate(request)?;let input=&request.params;
    let old=document.records.get(&collection);
    match operation.as_str(){
        "get"=>{let key=name(input,"key",128)?;Ok(old.and_then(|records|records.get(&key)).map(|r|serde_json::to_value(r).unwrap()).unwrap_or(Value::Null))},
        "list"=>{
            let cursor=match input.get("cursor"){None=>String::new(),Some(_)=>name(input,"cursor",128)?};
            let limit=match input.get("limit"){None=>32,Some(v)=>v.as_u64().filter(|n|(1..=64).contains(n)).ok_or_else(||HostError::invalid("Invalid page size"))?} as usize;
            let mut records=vec![];let mut bytes=0;let mut more=false;
            if let Some(table)=old {for(_,record)in table.range((std::ops::Bound::Excluded(cursor),std::ops::Bound::Unbounded)) {let size=serde_json::to_vec(record).map_err(error)?.len();if records.len()>=limit || bytes+size>48*1024{more=true;break;}bytes+=size;records.push(json!(record));}}
            let next=if more{records.last().and_then(|r|r.get("key")).cloned().unwrap_or(Value::Null)}else{Value::Null};
            Ok(json!({"records":records,"nextCursor":next}))
        },
        "changes"=>{
            let since=match input.get("since"){Some(Value::Null)=>return Ok(json!({"changes":[],"cursor":document.revision,"reset":false})),Some(v)=>v.as_i64().filter(|n|*n>=0 && *n<=document.revision).ok_or_else(||HostError::invalid("Invalid change cursor"))?,None=>return Err(HostError::invalid("Missing change cursor"))};
            if since<document.revision-256{return Ok(json!({"changes":[],"cursor":document.revision,"reset":true}));}
            let mut cursor=since;let mut changes=vec![];
            for c in document.changes.iter().filter(|c|c.revision>since).take(64){cursor=c.revision;if c.collection==collection{changes.push(json!({"key":c.key,"revision":c.revision,"kind":c.kind}));}}
            Ok(json!({"changes":changes,"cursor":cursor,"reset":false}))
        },
        "set"|"delete"=>{
            let key=name(input,"key",128)?;let previous=old.and_then(|records|records.get(&key));expected(input,previous.map(|r|r.revision))?;
            if operation=="delete" && previous.is_none(){return Ok(json!({"removed":false}));}
            let revision=document.revision.checked_add(1).filter(|n|*n<=9_007_199_254_740_991).ok_or_else(conflict)?;
            let result=if operation=="set"{
                let value=input.get("value").ok_or_else(||HostError::invalid("Missing storage value"))?;
                let raw=serde_json::to_vec(value).map_err(error)?;if raw.len()>16*1024{return Err(HostError::invalid("Value exceeds size limit"));}
                let count:usize=document.records.values().map(BTreeMap::len).sum();
                let total:usize=document.records.values().flat_map(|table|table.values()).map(|record|serde_json::to_vec(&record.value).map(|v|v.len()).unwrap_or(usize::MAX)).sum();
                let prior=previous.map(|r|serde_json::to_vec(&r.value).unwrap().len()).unwrap_or(0);
                if(previous.is_none() && count>=256) || total-prior+raw.len()>1024*1024{return Err(conflict());}
                let updated_at=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(error)?.as_millis() as i64;
                let record=Record{key:key.clone(),value:value.clone(),revision,updated_at};let result=json!(record);
                document.records.entry(collection.clone()).or_default().insert(key.clone(),record);result
            }else{document.records.get_mut(&collection).unwrap().remove(&key);json!({"removed":true})};
            document.revision=revision;document.changes.push(Change{collection,key,revision,kind:operation});
            if document.changes.len()>256{document.changes.drain(..document.changes.len()-256);}
            Ok(result)
        },_=>unreachable!(),
    }
}