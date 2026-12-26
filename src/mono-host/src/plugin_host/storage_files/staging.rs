//! Durable ownership for task-local temporary files; never infer ownership from .part alone.
use super::super::file_operations::{ManagedDirectory,ManagedFile};
use serde::{Deserialize,Serialize};
use std::{collections::BTreeSet,io::{self,Read,Write},path::{Path,PathBuf},sync::{Mutex,OnceLock}};

const PREFIX:&str=".mono-stage-";
#[derive(Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Record{version:u8,id:String}
pub(super) struct Staging{files:ManagedDirectory,path:PathBuf,record:PathBuf,lock:Option<ManagedFile>,owns_file:bool}

fn canonical_id(value:&str)->bool{uuid::Uuid::parse_str(value).is_ok_and(|id|id.to_string()==value)}
fn absent(error:&io::Error)->bool{error.kind()==io::ErrorKind::NotFound}

pub(super) fn recover(files:&ManagedDirectory,parent:&Path)->io::Result<()>{
    for entry in files.read_dir(parent)?{
        let path=entry?.path();
        let Some(id)=path.file_name().and_then(|name|name.to_str()).and_then(|name|name.strip_prefix(PREFIX)).and_then(|name|name.strip_suffix(".part")).filter(|id|canonical_id(id)) else{continue;};
        // The lock stays held while removing the exact file named by this record.
        let Ok(mut record)=files.open_rw(&path,false,false) else{continue;};
        if record.try_lock().is_err(){continue;}
        let mut bytes=Vec::new();(&mut record).take(513).read_to_end(&mut bytes)?;
        if bytes.len()>512{continue;}
        let Ok(info)=serde_json::from_slice::<Record>(&bytes) else{continue;};
        if info.version!=1 || info.id!=id{continue;}
        let pending=parent.join(format!("{id}.part"));
        match files.remove_file(&pending){Ok(())=>{},Err(error) if absent(&error)=>{},Err(_)=>continue,}
        drop(record);
        match files.remove_file(&path){Ok(())=>{},Err(error) if absent(&error)=>{},Err(error)=>return Err(error),}
    }
    Ok(())
}

pub(super) fn recover_once(files:&ManagedDirectory,parent:&Path)->io::Result<()>{
    static RECOVERED:OnceLock<Mutex<BTreeSet<PathBuf>>>=OnceLock::new();
    let recovered=RECOVERED.get_or_init(Default::default);
    if !recovered.lock().map_err(|_|io::ErrorKind::Other)?.insert(parent.to_path_buf()){return Ok(());}
    let result=recover(files,parent);
    if result.is_err(){if let Ok(mut recovered)=recovered.lock(){recovered.remove(parent);}}
    result
}

impl Staging{
    pub(super) fn create(files:&ManagedDirectory,parent:&Path)->io::Result<(Self,ManagedFile)>{
        recover_once(files,parent)?;
        let id=uuid::Uuid::new_v4().to_string();
        let path=parent.join(format!("{id}.part"));let record=parent.join(format!("{PREFIX}{id}.part"));
        let lock=files.create_new(&record)?;
        let mut owned=Self{files:files.clone(),path,record,lock:Some(lock),owns_file:false};
        owned.lock.as_ref().unwrap().try_lock()?;
        let output=files.create_new(&owned.path)?;
        owned.owns_file=true;
        let file=owned.lock.as_mut().unwrap();
        file.write_all(&serde_json::to_vec(&Record{version:1,id}).map_err(io::Error::other)?)?;file.sync_all()?;
        Ok((owned,output))
    }
    pub(super) fn path(&self)->&Path{&self.path}
}
impl Drop for Staging{
    fn drop(&mut self){
        // Issued cleanup is allowed after revocation, but only for these exact staging paths.
        let cleaned=if self.owns_file{match self.files.cleanup_staging(&self.path){Ok(())=>true,Err(error)=>absent(&error)}}else{true};
        drop(self.lock.take());
        if cleaned{let _=self.files.cleanup_staging(&self.record);}
    }
}
