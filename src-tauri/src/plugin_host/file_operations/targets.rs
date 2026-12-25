use super::super::{gateway::Binding, remote::access::Access};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{json, Value};
use std::{collections::BTreeMap, fs::{self, OpenOptions}, io::{Read, Seek, SeekFrom, Write}, path::{Component, Path, PathBuf}, time::UNIX_EPOCH};
struct Target { access: Access, path: PathBuf }
#[derive(Default)]
pub(crate) struct Targets { entries: BTreeMap<String, Target> }
fn invalid() -> HostError { HostError::invalid("Invalid selected file operation") }
fn io(_: std::io::Error) -> HostError { HostError::new(ErrorCode::Internal, "Selected file operation failed") }
fn missing() -> HostError { HostError::new(ErrorCode::NotFound, "Selected entry not found for this caller") }
fn denied() -> HostError { HostError::new(ErrorCode::PermissionDenied, "File path is outside the caller's authorized scope") }
fn same(left: &Binding, right: &Binding) -> bool {
    left.plugin_id == right.plugin_id && left.instance_id == right.instance_id && left.revision == right.revision
}
fn absolute(value: &str) -> Result<PathBuf> {
    let path = PathBuf::from(value);
    if value.is_empty() || value.len() > 32768 || value.contains('\0') || !path.is_absolute() ||
        path.components().any(|part| matches!(part, Component::ParentDir | Component::CurDir)) {
        return Err(invalid());
    }
    #[cfg(windows)] {
        use std::path::Prefix;
        if !matches!(path.components().next(), Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_) | Prefix::UNC(..) | Prefix::VerbatimUNC(..))) ||
            path.components().any(|part| matches!(part, Component::Normal(name) if name.to_string_lossy().contains(':'))) {
            return Err(invalid());
        }
    }
    Ok(path)
}
// Compare path components before touching the filesystem. A Windows selector
// returns extended canonical paths while plugins may pass ordinary drive paths.
fn scope_key(path: &Path) -> String {
    #[cfg(windows)] {
        let value = path.to_string_lossy().replace('\\', "/").to_ascii_lowercase();
        let value = if let Some(unc) = value.strip_prefix("//?/unc/") { format!("//{unc}") }
            else { value.strip_prefix("//?/").unwrap_or(&value).to_owned() };
        value.trim_end_matches('/').to_owned()
    }
    #[cfg(not(windows))] { path.to_string_lossy().trim_end_matches('/').to_owned() }
}
fn within(root: &Path, path: &Path) -> bool {
    let root = scope_key(root);
    let path = scope_key(path);
    path == root || path.strip_prefix(&root).is_some_and(|tail| tail.starts_with('/'))
}
fn canonical_plain(path: &Path) -> Result<PathBuf> {
    // Reject links and Windows reparse points on every original component,
    // not just the canonical destination. Never resolve an unauthorized path.
    for ancestor in path.ancestors().filter(|ancestor| ancestor.is_absolute()) { plain(ancestor)?; }
    path.canonicalize().map_err(io)
}
fn selected_path(root: &Path, input: &Path) -> Result<PathBuf> {
    if !within(root, input) { return Err(denied()); }
    let path = canonical_plain(input)?;
    // The registered root and resolved path are canonical; use the actual
    // component comparison here, including case-sensitive Windows directories.
    if !path.starts_with(root) { return Err(denied()); }
    if path != root && !plain(root)?.is_dir() { return Err(denied()); }
    Ok(path)
}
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
    if canonical_plain(&target.path)? != target.path { return Err(denied()); }
    plain(&target.path)
}
fn millis(time: std::io::Result<std::time::SystemTime>) -> Option<u64> {
    time.ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok()).and_then(|time| u64::try_from(time.as_millis()).ok())
}
fn descriptor(path: &Path) -> Result<Value> {
    let meta = plain(path)?;
    Ok(json!({"path":path.to_str().ok_or_else(invalid)?,"name":path.file_name().unwrap_or(path.as_os_str()).to_str().ok_or_else(invalid)?,"kind":if meta.is_dir(){"directory"}else{"file"},"size":meta.len(),"createdMs":millis(meta.created()),"modifiedMs":millis(meta.modified())}))
}
fn selection_descriptor(id: &str, path: &Path) -> Result<Value> {
    let mut value = descriptor(path)?;
    value["id"] = json!(id);
    Ok(value)
}
impl Targets {
    pub(crate) fn resource_reader(&self,id:&str,binding:&Binding,life:&super::super::lifecycle::Lifecycle,registry:&super::super::remote::registry::Registry)->Result<super::super::storage_files::Reader>{
        let target=self.get(id,binding)?;if !checked(target)?.is_file(){return Err(invalid());}
        super::super::storage_files::open_resolved_reader(&target.path,binding,life,registry)
    }
    pub(crate) fn selected_directory(&self, id: &str, binding: &Binding) -> Result<String> {
        let target = self.get(id, binding)?;
        if !checked(target)?.is_dir() { return Err(invalid()); }
        target.path.to_str().map(str::to_owned).ok_or_else(invalid)
    }
    pub(super) fn selected(&mut self, paths: Vec<String>, access: &Access) -> Result<Vec<Value>> {
        self.entries.retain(|_, entry| entry.access.check().is_ok());
        let mut prepared = Vec::new();
        for path in paths { let path = PathBuf::from(path).canonicalize().map_err(io)?; plain(&path)?; prepared.push(path); }
        if self.entries.len() + prepared.len() > 8192 || self.entries.values().filter(|entry| entry.access.consumer_binding.instance_id == access.consumer_binding.instance_id).count() + prepared.len() > 2048 { return Err(HostError::new(ErrorCode::Conflict,"Too many selected entries")); }
        let ids: Vec<String> = prepared.iter().map(|_| uuid::Uuid::new_v4().to_string()).collect();
        let values = ids.iter().zip(&prepared).map(|(id,path)| selection_descriptor(id,path)).collect::<Result<Vec<_>>>()?;
        for (id, path) in ids.into_iter().zip(prepared) { self.entries.insert(id, Target { access:access.clone(),path }); }
        Ok(values)
    }
    fn get(&self, id: &str, binding: &Binding) -> Result<&Target> {
        self.entries.get(id).filter(|target| { same(&target.access.consumer_binding,binding) && target.access.check().is_ok() }).ok_or_else(missing)
    }
    pub(super) fn dispatch(&mut self, method: &str, params: &Value, access: &Access, check: &dyn Fn()->Result<()>, library_file: &dyn Fn(&str)->Result<bool>) -> Result<Value> {
        check()?; self.entries.retain(|_, entry| entry.access.check().is_ok());
        let binding = &access.consumer_binding;
        if method == "releaseEntry" {
            let id = params["id"].as_str().ok_or_else(invalid)?;
            self.get(id,binding)?; self.entries.remove(id); return Ok(Value::Null);
        }
        let input = params["path"].as_str().ok_or_else(invalid)?;
        let raw = absolute(input)?;
        let selected = self.entries.values().filter(|entry| same(&entry.access.consumer_binding,binding) && within(&entry.path,&raw))
            .max_by_key(|entry| entry.path.components().count()).map(|entry| entry.path.clone());
        let path = if let Some(root) = selected {
            selected_path(&root,&raw)?
        } else if matches!(method,"stat"|"readChunk") && library_file(input)? {
            // Library permission authorizes only a currently indexed local file,
            // never its containing directory, and never a write/delete operation.
            let path = canonical_plain(&raw)?;
            if !plain(&path)?.is_file() { return Err(denied()); }
            path
        } else { return Err(denied()); };
        check()?;
        let meta = plain(&path)?;
        match method {
            "stat" => descriptor(&path),
            "listDirectory" => {
                if !meta.is_dir(){return Err(invalid());}
                let offset=params["offset"].as_u64().ok_or_else(invalid)? as usize;let limit=params["limit"].as_u64().ok_or_else(invalid)? as usize;
                if offset>10000 || !(1..=100).contains(&limit){return Err(invalid());}
                let mut paths=Vec::new();for entry in fs::read_dir(&path).map_err(io)?{check()?;let child=entry.map_err(io)?.path();plain(&child)?;paths.push(child);if paths.len()>10000{return Err(HostError::new(ErrorCode::Conflict,"Directory listing limit exceeded"));}}
                paths.sort();let total=paths.len();let page:Vec<_>=paths.into_iter().skip(offset).take(limit).collect();
                let entries=page.into_iter().map(|path|descriptor(&path)).collect::<Result<Vec<_>>>()?;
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
                match fs::symlink_metadata(&destination) {
                    Ok(_) => return Err(HostError::new(ErrorCode::Conflict,"Destination already exists")),
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
                    Err(error) => return Err(io(error)),
                }
                if method=="rename" && path.parent().is_none(){return Err(invalid());}
                check()?;
                if method=="createFile"{OpenOptions::new().write(true).create_new(true).open(&destination).map_err(io)?;}
                else if method=="createDirectory"{fs::create_dir(&destination).map_err(io)?;}
                else {
                    fs::rename(&path,&destination).map_err(io)?;
                    for entry in self.entries.values_mut().filter(|entry|same(&entry.access.consumer_binding,binding)) {
                        if let Ok(relative) = entry.path.strip_prefix(&path) { entry.path = destination.join(relative); }
                    }
                }
                descriptor(&destination)
            },
            "remove" => {
                if path.parent().is_none(){return Err(invalid());}
                check()?;
                let recursive=params["recursive"].as_bool().ok_or_else(invalid)?;
                if meta.is_dir() && recursive {
                    let mut tree=Vec::new(); deletion_tree(&path,0,&mut tree,check)?;
                    for entry in tree { check()?;if plain(&entry)?.is_dir(){fs::remove_dir(entry).map_err(io)?;}else{fs::remove_file(entry).map_err(io)?;} }
                } else if meta.is_dir(){fs::remove_dir(&path).map_err(io)?;}else{fs::remove_file(&path).map_err(io)?;}
                self.entries.retain(|_,entry|!(same(&entry.access.consumer_binding,binding) && entry.path.starts_with(&path)));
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

#[cfg(test)]
mod path_tests {
    use super::*;
    use crate::plugin_host::remote::schema::Schema;
    use std::sync::{Arc,atomic::{AtomicBool,Ordering}};

    fn fixture(name:&str, lease:&Arc<AtomicBool>)->Access {
        Access::file_operations_fixture(Binding{plugin_id:"fixture.files".into(),instance_id:name.into(),revision:"fixture".into()},lease)
    }
    struct Temp { root: PathBuf, parent: PathBuf }
    impl Temp {
        fn new()->Self {
            let parent=std::env::temp_dir().canonicalize().unwrap();
            let root=parent.join(format!("mono-file-path-fixture-{}",uuid::Uuid::new_v4()));
            fs::create_dir(&root).unwrap();
            Self{root,parent}
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            if self.root.parent()==Some(self.parent.as_path()) && self.root.file_name().is_some_and(|name|name.to_string_lossy().starts_with("mono-file-path-fixture-")) {
                let _=fs::remove_dir_all(&self.root);
            }
        }
    }
    fn contract()->Value { serde_json::from_str(include_str!("../../../../packages/plugin-contracts/src/file-operations-remote.json")).unwrap() }
    fn call(targets:&mut Targets,method:&str,params:Value,access:&Access,library:&dyn Fn(&str)->Result<bool>)->Result<Value> {
        let definition=contract();
        let schemas=&definition["methods"][method];
        assert!(Schema::parse(&schemas["input"]).unwrap().accepts(&params),"invalid fixture input {method}");
        let result=targets.dispatch(method,&params,access,&||access.check(),library)?;
        assert!(Schema::parse(&schemas["output"]).unwrap().accepts(&result),"invalid response {method}: {result}");
        Ok(result)
    }
    #[test]
    fn selected_directory_path_operations_and_selection_resource_id() {
        let temp=Temp::new(); let selected=temp.root.join("selected");fs::create_dir(&selected).unwrap();
        let outside=temp.root.join("selected-other.txt");fs::write(&outside,b"hidden").unwrap();
        let lease=Arc::new(AtomicBool::new(true));let access=fixture("owner",&lease); let other=fixture("other",&lease);
        let mut targets=Targets::default(); let selection=targets.selected(vec![selected.to_str().unwrap().to_owned()],&access).unwrap();
        let id=selection[0]["id"].as_str().unwrap();
        assert_eq!(targets.selected_directory(id,&access.consumer_binding).unwrap(),selected.to_str().unwrap());
        assert!(Schema::parse(&contract()["methods"]["readSelection"]["output"]).unwrap().accepts(&json!({"done":true,"entries":selection})));
        let no_library=|_:&str| Ok(false);
        let directory=call(&mut targets,"createDirectory",json!({"path":selected,"name":"sub"}),&access,&no_library).unwrap();
        let dir=PathBuf::from(directory["path"].as_str().unwrap());
        assert!(directory.get("id").is_none());
        let file=call(&mut targets,"createFile",json!({"path":dir,"name":"fixture.bin"}),&access,&no_library).unwrap();
        let path=PathBuf::from(file["path"].as_str().unwrap());
        call(&mut targets,"writeChunk",json!({"path":path,"offset":0,"dataBase64":"YWJj","truncate":true}),&access,&no_library).unwrap();
        let stat=call(&mut targets,"stat",json!({"path":path}),&access,&no_library).unwrap();
        assert_eq!(stat["size"],3);assert!(stat.get("createdMs").is_some());
        #[cfg(windows)] assert!(stat["createdMs"].is_u64());
        assert!(stat.get("id").is_none());
        let read=call(&mut targets,"readChunk",json!({"path":path,"offset":0,"maxBytes":32}),&access,&no_library).unwrap();
        assert_eq!(read["dataBase64"],"YWJj");
        let listing=call(&mut targets,"listDirectory",json!({"path":dir,"offset":0,"limit":10}),&access,&no_library).unwrap();
        assert_eq!(listing["total"],1);assert_eq!(listing["entries"][0]["path"],path.to_str().unwrap());assert_eq!(targets.entries.len(),1);
        assert_eq!(call(&mut targets,"stat",json!({"path":outside}),&access,&no_library).unwrap_err().code,ErrorCode::PermissionDenied);
        assert_eq!(call(&mut targets,"stat",json!({"path":path}),&other,&no_library).unwrap_err().code,ErrorCode::PermissionDenied);
        let traversal=format!("{}{sep}..{sep}selected-other.txt",selected.display(),sep=std::path::MAIN_SEPARATOR);
        assert!(absolute(&traversal).is_err() || call(&mut targets,"stat",json!({"path":traversal}),&access,&no_library).is_err());
        #[cfg(windows)] assert!(absolute(&format!("{}:alternate",path.display())).is_err());
        let renamed=call(&mut targets,"rename",json!({"path":path,"name":"renamed.bin"}),&access,&no_library).unwrap();
        let renamed_path=PathBuf::from(renamed["path"].as_str().unwrap());
        assert!(!path.exists());assert!(renamed_path.is_file());
        call(&mut targets,"remove",json!({"path":renamed_path,"recursive":false}),&access,&no_library).unwrap();
        call(&mut targets,"remove",json!({"path":dir,"recursive":false}),&access,&no_library).unwrap();
        call(&mut targets,"releaseEntry",json!({"id":id}),&access,&no_library).unwrap();
        assert_eq!(call(&mut targets,"stat",json!({"path":selected}),&access,&no_library).unwrap_err().code,ErrorCode::PermissionDenied);
        assert!(outside.exists());
    }
    #[test]
    fn indexed_file_path_is_read_only_and_not_implicit_directory_authority() {
        let temp=Temp::new();let library_path=temp.root.join("recorded.bin");let unrelated=temp.root.join("private.bin");
        fs::write(&library_path,b"abc").unwrap();fs::write(&unrelated,b"secret").unwrap();
        let lease=Arc::new(AtomicBool::new(true));let access=fixture("library",&lease);
        let mut targets=Targets::default();let indexed=|path:&str|Ok(path==library_path.to_str().unwrap());
        let stat=call(&mut targets,"stat",json!({"path":library_path}),&access,&indexed).unwrap();assert_eq!(stat["size"],3);
        assert_eq!(call(&mut targets,"readChunk",json!({"path":library_path,"offset":0,"maxBytes":3}),&access,&indexed).unwrap()["dataBase64"],"YWJj");
        assert!(call(&mut targets,"stat",json!({"path":unrelated}),&access,&indexed).is_err());
        assert!(call(&mut targets,"stat",json!({"path":library_path}),&access,&|_|Ok(false)).is_err());
        assert!(call(&mut targets,"listDirectory",json!({"path":temp.root,"offset":0,"limit":1}),&access,&indexed).is_err());
        assert!(call(&mut targets,"rename",json!({"path":library_path,"name":"new.bin"}),&access,&indexed).is_err());
        assert!(call(&mut targets,"remove",json!({"path":library_path,"recursive":false}),&access,&indexed).is_err());
        assert!(call(&mut targets,"writeChunk",json!({"path":library_path,"offset":0,"dataBase64":"eA==","truncate":true}),&access,&indexed).is_err());
        assert_eq!(fs::read(&library_path).unwrap(),b"abc");assert_eq!(targets.entries.len(),0);
        assert!(!Schema::parse(&contract()["methods"]["stat"]["input"]).unwrap().accepts(&json!({"id":"12345678-1234-1234-1234-123456789012"})));
        lease.store(false,Ordering::Release);assert!(call(&mut targets,"stat",json!({"path":library_path}),&access,&indexed).is_err());
    }
}
