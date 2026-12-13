//! Host-owned JSONL stream. All disk IO goes through the file-operations capability.

use super::super::file_operations::{ManagedDirectory,ManagedFile};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use serde::{Deserialize,Serialize};
use serde_json::Value;
use std::{io::{Read,Write},path::PathBuf,sync::{Weak,atomic::{AtomicBool,Ordering}}};
#[derive(Clone,Debug,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct StreamOptions {
    pub max_file_bytes:u64,pub max_total_bytes:u64,pub retention_days:u32,pub timezone_offset_minutes:i32,
}
impl Default for StreamOptions {fn default()->Self{Self{max_file_bytes:8*1024*1024,max_total_bytes:64*1024*1024,retention_days:7,timezone_offset_minutes:0}}}
impl StreamOptions {
    pub(crate) fn validate(&self)->Result<()>{
        if !(64*1024..=64*1024*1024).contains(&self.max_file_bytes) || self.max_total_bytes<self.max_file_bytes || self.max_total_bytes>1024*1024*1024 || !(1..=365).contains(&self.retention_days) || !(-720..=840).contains(&self.timezone_offset_minutes){return Err(invalid());}Ok(())
    }
}
#[derive(Clone,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Segment {name:String,date:String,created:i64,size:u64,closed:bool}
#[derive(Default,Deserialize,Serialize)]
#[serde(deny_unknown_fields)]
struct Index {version:u32,segments:Vec<Segment>}
pub(crate) struct RecordStream {files:ManagedDirectory,folder:PathBuf,storage:Weak<AtomicBool>,options:StreamOptions,index:Index,file:Option<ManagedFile>,poisoned:bool}
fn invalid()->HostError{HostError::invalid("Invalid record stream configuration or index")}
fn io(_:std::io::Error)->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Record stream IO failed")}
impl RecordStream {
    pub(crate) fn open(files:ManagedDirectory,purpose:&str,storage:Weak<AtomicBool>,options:StreamOptions)->Result<Self>{
        options.validate()?;if !matches!(purpose,"events"|"application"|"runtime"){return Err(invalid());}
        files.ensure_directory(files.root()).map_err(io)?;let folder=files.root().join(purpose);files.ensure_directory(&folder).map_err(io)?;
        let path=folder.join(".mono-record-index.json");
        let index=if files.exists(&path).map_err(io)?{
            let mut bytes=Vec::new();files.open(&path).map_err(io)?.take(1024*1024+1).read_to_end(&mut bytes).map_err(io)?;
            if bytes.len()>1024*1024{return Err(invalid());}
            let index:Index=serde_json::from_slice(&bytes).map_err(|_|invalid())?;
            if index.version!=1 || index.segments.len()>4096 || index.segments.iter().filter(|entry|!entry.closed).count()>1{return Err(invalid());}
            let mut names=std::collections::BTreeSet::new();
            for (position,entry) in index.segments.iter().enumerate(){
                if entry.size>64*1024*1024 || entry.created<0 || !valid_name(&entry.name,&entry.date) || !names.insert(entry.name.clone()) || (!entry.closed && position+1!=index.segments.len()){return Err(invalid());}
            } index
        }else{Index{version:1,segments:vec![]}};
        let mut stream=Self{files,folder,storage,options,index,file:None,poisoned:false};stream.check()?;
        if stream.index.segments.last().is_some_and(|entry|!entry.closed){stream.recover()?;}
        Ok(stream)
    }
    fn check(&self)->Result<()>{
        if self.poisoned || !self.storage.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)){return Err(HostError::new(ErrorCode::ServiceUnavailable,"Record stream provider is unavailable"));}
        self.files.check().map_err(io)
    }
    fn save_index(&self)->Result<()>{
        self.check()?;let path=self.folder.join(format!("{}.part",uuid::Uuid::new_v4()));let target=self.folder.join(".mono-record-index.json");
        let result=(||{let mut file=self.files.create_new(&path).map_err(io)?;file.write_all(&serde_json::to_vec(&self.index).map_err(|_|invalid())?).map_err(io)?;file.sync_all().map_err(io)?;drop(file);self.files.replace(&path,&target).map_err(io)})();
        if result.is_err(){let _=self.files.cleanup_staging(&path);}result
    }
    fn recover(&mut self)->Result<()>{
        let segment=self.index.segments.last_mut().ok_or_else(invalid)?;let path=self.folder.join(&segment.name);
        let length=self.files.metadata(&path).map_err(io)?.len();if length>64*1024*1024+32768{return Err(invalid());}
        let mut bytes=Vec::new();self.files.open(&path).map_err(io)?.take(length+1).read_to_end(&mut bytes).map_err(io)?;
        let complete=bytes.iter().rposition(|byte|*byte==b'\n').map_or(0,|position|position+1);
        for line in bytes[..complete].split_inclusive(|byte|*byte==b'\n'){if !serde_json::from_slice::<Value>(line).is_ok_and(|value|value.is_object()){return Err(HostError::new(ErrorCode::Conflict,"Record file has a damaged complete line"));}}
        let mut file=self.files.open_append(&path).map_err(io)?;
        if complete!=bytes.len(){file.set_len(complete as u64).map_err(io)?;file.sync_all().map_err(io)?;}
        segment.size=complete as u64;self.file=Some(file);self.save_index()
    }
    pub(crate) fn append(&mut self,value:&Value)->Result<()> {self.append_at(value,chrono::Utc::now())}
    pub(crate) fn append_at(&mut self,value:&Value,now:chrono::DateTime<chrono::Utc>)->Result<()> {
        self.check()?;if !value.is_object(){return Err(invalid());}
        let mut bytes=serde_json::to_vec(value).map_err(|_|invalid())?;bytes.push(b'\n');
        if bytes.len()>32768{return Err(HostError::invalid("Record exceeds its byte limit"));}
        let timezone=chrono::FixedOffset::east_opt(self.options.timezone_offset_minutes*60).ok_or_else(invalid)?;
        let date=now.with_timezone(&timezone).format("%Y-%m-%d").to_string();
        if self.index.segments.last().is_some_and(|entry|!entry.closed && (entry.date!=date || entry.size+bytes.len() as u64>self.options.max_file_bytes)){
            self.flush(true)?;self.file=None;self.index.segments.last_mut().unwrap().closed=true;self.save_index()?;
        }
        self.clean(now.timestamp(),bytes.len() as u64)?;
        if self.file.is_none(){
            let mut sequence=1u32;let (name,path)=loop{let name=format!("{date}.{sequence:03}.jsonl");let path=self.folder.join(&name);if !self.files.exists(&path).map_err(io)?{break(name,path);}sequence+=1;if sequence>9999{return Err(HostError::new(ErrorCode::Conflict,"Record file sequence limit exceeded"));}};
            if self.index.segments.len()>=4096{return Err(HostError::new(ErrorCode::Conflict,"Record file count limit exceeded"));}
            drop(self.files.create_new(&path).map_err(io)?);
            self.index.segments.push(Segment{name,date,created:now.timestamp(),size:0,closed:false});
            if let Err(error)=self.save_index(){self.poisoned=true;return Err(error);}self.file=Some(self.files.open_append(&path).map_err(io)?);
        }
        let previous=self.index.segments.last().unwrap().size;let file=self.file.as_mut().unwrap();
        if let Err(error)=file.write_all(&bytes){let _=file.set_len(previous);self.poisoned=true;return Err(io(error));}
        self.index.segments.last_mut().unwrap().size+=bytes.len() as u64;
        // The index identifies ownership; the current file's actual tail is authoritative after restart.
        Ok(())
    }
    fn clean(&mut self,now:i64,incoming:u64)->Result<()> {
        let mut total:u64=self.index.segments.iter().map(|entry|entry.size).sum();let mut changed=false;let mut kept=Vec::new();
        for entry in &self.index.segments {
            if entry.closed && (now.saturating_sub(entry.created)>i64::from(self.options.retention_days)*86400 || total+incoming>self.options.max_total_bytes){
                self.check()?;let path=self.folder.join(&entry.name);if self.files.exists(&path).map_err(io)?{self.files.remove_file(&path).map_err(io)?;}total=total.saturating_sub(entry.size);changed=true;
            }else{kept.push(entry.clone());}
        }
        if changed{self.index.segments=kept;self.save_index()?;}
        if total+incoming>self.options.max_total_bytes{return Err(HostError::new(ErrorCode::Conflict,"Record stream capacity exceeded"));}Ok(())
    }
    pub(crate) fn flush(&mut self,sync:bool)->Result<()> {self.check()?;if let Some(file)=&mut self.file{file.flush().map_err(io)?;if sync{file.sync_all().map_err(io)?;}}self.save_index()}
    pub(crate) fn close(&mut self)->Result<()> {let result=self.flush(true);self.file=None;self.poisoned=true;result}
}
fn valid_name(name:&str,date:&str)->bool {
    if chrono::NaiveDate::parse_from_str(date,"%Y-%m-%d").is_err(){return false;}
    name.strip_prefix(&format!("{date}.")).and_then(|value|value.strip_suffix(".jsonl")).is_some_and(|value|value.len()>=3 && value.len()<=4 && value.bytes().all(|byte|byte.is_ascii_digit()))
}
