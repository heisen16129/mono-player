use super::super::{gateway::Binding, remote::access::Access};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{json, Value};
use std::{collections::BTreeMap, fs::{self, OpenOptions}, io::{Read, Seek, SeekFrom, Write}, path::{Path, PathBuf}, time::UNIX_EPOCH};
struct Target { access: Access, root: PathBuf, path: PathBuf, native_selection: bool }
#[derive(Default)]
pub(crate) struct Targets { entries: BTreeMap<String, Target> }
fn invalid() -> HostError { HostError::invalid("Invalid selected file operation") }
fn io(_: std::io::Error) -> HostError { HostError::new(ErrorCode::Internal, "Selected file operation failed") }
fn missing() -> HostError { HostError::new(ErrorCode::NotFound, "Selected entry not found for this caller") }
fn plain(path: &Path) -> Result<fs::Metadata> {
    let meta = fs::symlink_metadata(path).map_err(io)?;
    #[cfg(windows)] { use std::os::windows::fs::MetadataExt; if meta.file_attributes() & 0x400 != 0 { return Err(invalid()); } }
    if meta.file_type().is_symlink() || !(meta.is_dir() || meta.is_file()) { return Err(invalid()); } Ok(meta)
}
fn leaf(name: &str) -> Result<&str> {
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    if name.is_empty() || name.chars().count() > 255 || name.trim() != name || name.ends_with('.') || name.contains(['/', '\\', ':', '\0', '<', '>', '|', '?', '*', '"']) || name == "." || name == ".."
        || matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4 && matches!(stem.as_bytes()[3], b'1'..=b'9')) { return Err(invalid()); }
    Ok(name)
}
fn checked(target: &Target) -> Result<fs::Metadata> {
    if !target.path.starts_with(&target.root) { return Err(invalid()); }
    plain(&target.root)?;
    let relative = target.path.strip_prefix(&target.root).map_err(|_| invalid())?;
    let mut path = target.root.clone();
    for component in relative.components() { path.push(component); plain(&path)?; }
    plain(&target.path)
}
fn descriptor(id: &str, path: &Path) -> Result<Value> {
    let meta = plain(path)?;
    Ok(json!({"id":id,"path":path.to_str().ok_or_else(invalid)?,"name":path.file_name().unwrap_or(path.as_os_str()).to_str().ok_or_else(invalid)?,"kind":if meta.is_dir(){"directory"}else{"file"},"size":meta.len(),"modifiedMs":meta.modified().ok().and_then(|time|time.duration_since(UNIX_EPOCH).ok()).map(|time|time.as_millis() as u64)}))
}
impl Targets {
    pub(crate) fn resource_reader(&self,id:&str,binding:&Binding,life:&super::super::lifecycle::Lifecycle,registry:&super::super::remote::registry::Registry)->Result<super::super::storage_files::Reader>{
        let target=self.get(id,binding)?;if !checked(target)?.is_file(){return Err(invalid());}
        super::super::storage_files::open_resolved_reader(&target.path,binding,life,registry)
    }
    pub(crate) fn selected_directory(&self, id: &str, binding: &Binding) -> Result<String> {
        let target = self.get(id, binding)?;
        if !target.native_selection || !checked(target)?.is_dir() { return Err(invalid()); }
        target.path.to_str().map(str::to_owned).ok_or_else(invalid)
    }
    fn add(&mut self, access: Access, root: PathBuf, path: PathBuf) -> Result<Value> {
        if self.entries.len() >= 8192 || self.entries.values().filter(|entry| entry.access.consumer_binding.instance_id == access.consumer_binding.instance_id).count() >= 2048 { return Err(HostError::new(ErrorCode::Conflict,"Too many selected entry references")); }
        let id = uuid::Uuid::new_v4().to_string(); let result = descriptor(&id, &path)?;
        self.entries.insert(id, Target { access, root, path, native_selection: false }); Ok(result)
    }
    pub(super) fn selected(&mut self, paths: Vec<String>, access: &Access) -> Result<Vec<Value>> {
        self.entries.retain(|_, entry| entry.access.check().is_ok());
        let mut prepared = Vec::new();
        for path in paths { let path = PathBuf::from(path).canonicalize().map_err(io)?; plain(&path)?; prepared.push(path); }
        if self.entries.len() + prepared.len() > 8192 || self.entries.values().filter(|entry| entry.access.consumer_binding.instance_id == access.consumer_binding.instance_id).count() + prepared.len() > 2048 { return Err(HostError::new(ErrorCode::Conflict,"Too many selected entries")); }
        let ids: Vec<String> = prepared.iter().map(|_| uuid::Uuid::new_v4().to_string()).collect();
        let values = ids.iter().zip(&prepared).map(|(id,path)| descriptor(id,path)).collect::<Result<Vec<_>>>()?;
        for (id, path) in ids.into_iter().zip(prepared) { self.entries.insert(id, Target { access:access.clone(),root:path.clone(),path,native_selection: true }); }
        Ok(values)
    }
    fn get(&self, id: &str, binding: &Binding) -> Result<&Target> {
        self.entries.get(id).filter(|target| { let original=&target.access.consumer_binding;original.plugin_id==binding.plugin_id && original.instance_id==binding.instance_id && original.revision==binding.revision && target.access.check().is_ok() }).ok_or_else(missing)
    }
    pub(super) fn dispatch(&mut self, method: &str, params: &Value, access: &Access, check: &dyn Fn()->Result<()>) -> Result<Value> {
        check()?; self.entries.retain(|_, entry| entry.access.check().is_ok());
        let id=params["id"].as_str().ok_or_else(invalid)?;
        if method=="releaseEntry" { self.get(id,&access.consumer_binding)?; self.entries.remove(id); return Ok(Value::Null); }
        let target=self.get(id,&access.consumer_binding)?;let meta=checked(target)?;
        let path=target.path.clone();let root=target.root.clone();
        match method {
            "stat" => descriptor(id,&path),
            "listDirectory" => {
                if !meta.is_dir(){return Err(invalid());}
                let offset=params["offset"].as_u64().ok_or_else(invalid)? as usize;let limit=params["limit"].as_u64().ok_or_else(invalid)? as usize;
                if offset>10000 || !(1..=100).contains(&limit){return Err(invalid());}
                let mut paths=Vec::new();for entry in fs::read_dir(&path).map_err(io)?{check()?;let child=entry.map_err(io)?.path();plain(&child)?;paths.push(child);if paths.len()>10000{return Err(HostError::new(ErrorCode::Conflict,"Directory listing limit exceeded"));}}
                paths.sort();let total=paths.len();let page:Vec<_>=paths.into_iter().skip(offset).take(limit).collect();
                if self.entries.len()+page.len()>8192 || self.entries.values().filter(|entry|entry.access.consumer_binding.instance_id==access.consumer_binding.instance_id).count()+page.len()>2048{return Err(HostError::new(ErrorCode::Conflict,"Too many entry references"));}
                let entries=page.into_iter().map(|path|self.add(access.clone(),root.clone(),path)).collect::<Result<Vec<_>>>()?;
                Ok(json!({"entries":entries,"total":total}))
            },
            "readChunk" => {
                if !meta.is_file(){return Err(invalid());}let offset=params["offset"].as_u64().ok_or_else(invalid)?;let max=params["maxBytes"].as_u64().ok_or_else(invalid)?;
                if offset>meta.len() || !(1..=32768).contains(&max){return Err(invalid());}
                let mut file=fs::File::open(path).map_err(io)?;file.seek(SeekFrom::Start(offset)).map_err(io)?;
                let mut data=vec![0;max.min(meta.len()-offset) as usize];file.read_exact(&mut data).map_err(io)?;check()?;
                Ok(json!({"dataBase64":STANDARD.encode(&data),"nextOffset":offset+data.len() as u64,"eof":offset+data.len() as u64==meta.len()}))
            },
            "writeChunk" => {
                if !meta.is_file(){return Err(invalid());}let offset=params["offset"].as_u64().ok_or_else(invalid)?;let encoded=params["dataBase64"].as_str().ok_or_else(invalid)?;let truncate=params["truncate"].as_bool().ok_or_else(invalid)?;
                if encoded.len()>43692 || offset>meta.len(){return Err(invalid());}let data=STANDARD.decode(encoded).map_err(|_|invalid())?;
                if data.len()>32768 || STANDARD.encode(&data)!=encoded || (data.is_empty()&&!truncate){return Err(invalid());}
                check()?;let mut file=OpenOptions::new().write(true).open(&path).map_err(io)?;file.seek(SeekFrom::Start(offset)).map_err(io)?;file.write_all(&data).map_err(io)?;
                let next=offset+data.len() as u64;if truncate{file.set_len(next).map_err(io)?;}file.sync_all().map_err(io)?;
                Ok(json!({"written":data.len(),"nextOffset":next}))
            },
            "createFile" | "createDirectory" | "rename" => {
                let name=leaf(params["name"].as_str().ok_or_else(invalid)?)?;
                let destination=if method=="rename"{path.parent().ok_or_else(invalid)?.join(name)}else{if !meta.is_dir(){return Err(invalid());}path.join(name)};
                if destination.exists(){return Err(HostError::new(ErrorCode::Conflict,"Destination already exists"));}
                if method=="rename" && path.parent().is_none(){return Err(invalid());}
                if self.entries.len()>=8192 || self.entries.values().filter(|entry|entry.access.consumer_binding.instance_id==access.consumer_binding.instance_id).count()>=2048{return Err(HostError::new(ErrorCode::Conflict,"Too many selected entries"));}
                check()?;
                if method=="createFile"{OpenOptions::new().write(true).create_new(true).open(&destination).map_err(io)?;}
                else if method=="createDirectory"{fs::create_dir(&destination).map_err(io)?;}
                else {fs::rename(&path,&destination).map_err(io)?;self.entries.retain(|_,entry|!(entry.access.consumer_binding.plugin_id==access.consumer_binding.plugin_id && entry.path.starts_with(&path)));}
                let scope=if root==path && method=="rename"{destination.clone()}else{root};
                self.add(access.clone(),scope,destination)
            },
            "remove" => {
                if path.parent().is_none(){return Err(invalid());}
                check()?;
                let recursive=params["recursive"].as_bool().ok_or_else(invalid)?;
                if meta.is_dir() && recursive {
                    let mut tree=Vec::new(); deletion_tree(&path,0,&mut tree,check)?;
                    for entry in tree { check()?;if plain(&entry)?.is_dir(){fs::remove_dir(entry).map_err(io)?;}else{fs::remove_file(entry).map_err(io)?;} }
                } else if meta.is_dir(){fs::remove_dir(&path).map_err(io)?;}else{fs::remove_file(&path).map_err(io)?;}
                self.entries.retain(|_,entry|!(entry.access.consumer_binding.plugin_id==access.consumer_binding.plugin_id && entry.path.starts_with(&path)));
                Ok(Value::Null)
            },
            _=>Err(HostError::new(ErrorCode::NotFound,"Unknown selected file operation")),
        }
    }
}

fn deletion_tree(path:&Path,depth:usize,tree:&mut Vec<PathBuf>,check:&dyn Fn()->Result<()>)->Result<()> {
    check()?;if depth>64 || tree.len()>=10000{return Err(HostError::new(ErrorCode::Conflict,"Recursive deletion limit exceeded"));}
    if plain(path)?.is_dir(){for entry in fs::read_dir(path).map_err(io)?{deletion_tree(&entry.map_err(io)?.path(),depth+1,tree,check)?;}}
    if tree.len()>=10000{return Err(HostError::new(ErrorCode::Conflict,"Recursive deletion limit exceeded"));}
    tree.push(path.to_path_buf());Ok(())
}
