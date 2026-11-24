use super::collections::{validate, name};
use crate::models::plugin_host::{ErrorCode, HostError, Request, Result};

use serde::Serialize;
use serde_json::{json, Value};
use std::{io::Read, path::Path};

use super::document::Document;
fn error(details: impl std::fmt::Display)->HostError {
    
    let _=details;
    HostError::new(ErrorCode::ServiceUnavailable,"JSON storage unavailable")
}

/// Shared JSON backend IO, also used by boot-time application domains.
pub(super) fn read_file<T:serde::de::DeserializeOwned>(root:&Path,path:&Path)->Result<Option<T>> {
    let files=crate::plugin_host::storage_files::TaskFiles::read_scope(root.to_path_buf()).map_err(error)?;
    let file=match files.open(path){Ok(file)=>file,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(e)=>return Err(error(e))};
    let mut raw=Vec::new();file.take(2*1024*1024+1).read_to_end(&mut raw).map_err(error)?;
    if raw.len()>2*1024*1024{return Err(error("Document too large"));}
    serde_json::from_slice(&raw).map(Some).map_err(error)
}
pub(super) fn write_file<T:Serialize>(root:&Path,path:&Path,value:&T)->Result<()> {
    let bytes=serde_json::to_vec(value).map_err(error)?;
    if bytes.len()>2*1024*1024{return Err(error("Document exceeds size limit"));}
    let files=crate::plugin_host::storage_files::TaskFiles::new(root.to_path_buf()).map_err(error)?;
    files.replace(path,&bytes).map_err(error)
}

/// All production calls hold the shared host storage mutex, including Node calls.
/// Directory and file identity derive from the native database and binding only.

pub(super) fn dispatch_at(root:&Path,plugin:&str,request:&Request)->Result<Value>{
    validate(request)?;
    // IDs are host-authenticated, but still validate before forming file names.
    name(&json!({"plugin":plugin}),"plugin",128)?;
    let path=root.join(format!("{plugin}.json"));
    let mut document=read_file::<Document>(root,&path)?.unwrap_or_default();
    validate_document(&document)?;
    let revision=document.revision;
    let result=super::document::dispatch(&mut document,request)?;
    if document.revision!=revision {persist(root,&path,&document)?;}
    Ok(result)
}

fn persist(root:&Path,path:&Path,document:&Document)->Result<()>{
    write_file(root,path,document)
}
fn validate_document(document:&Document)->Result<()> {
    if document.format_version!=1 {return Err(HostError::new(ErrorCode::Unsupported,"Unsupported JSON storage format"));}
    if !(0..=9_007_199_254_740_991).contains(&document.revision) || document.changes.len()>256 {return Err(error("Invalid JSON storage revision"));}
    let mut count=0;let mut total=0;
    for(collection,table)in &document.records {
        name(&json!({"name":collection}),"name",64)?;
        for(key,record)in table {
            name(&json!({"name":key}),"name",128)?;
            if record.key!=*key || record.revision<1 || record.revision>document.revision || record.updated_at<0 {return Err(error("Invalid stored record"));}
            let size=serde_json::to_vec(&record.value).map_err(error)?.len();count+=1;total+=size;
            if size>16*1024 || count>256 || total>1024*1024 {return Err(error("Stored quota exceeded"));}
        }
    }
    let first=(document.revision-255).max(1);
    if document.changes.len()!=document.revision.min(256) as usize {return Err(error("Invalid change journal"));}
    for(index,change)in document.changes.iter().enumerate() {
        name(&json!({"name":change.collection}),"name",64)?;name(&json!({"name":change.key}),"name",128)?;
        if change.revision!=first+index as i64 || !matches!(change.kind.as_str(),"set"|"delete") {return Err(error("Invalid change journal"));}
    }
    Ok(())
}
