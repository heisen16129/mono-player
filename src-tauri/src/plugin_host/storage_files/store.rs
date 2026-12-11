use crate::{models::plugin_host::{ErrorCode, HostError, Result}, plugin_host::gateway::Binding};
use crate::plugin_host::file_operations::{ManagedDirectory, ManagedFile};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{collections::{BTreeMap,BTreeSet}, io::{Read, Seek, SeekFrom, Write}, path::PathBuf, sync::{Weak, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant}};
mod recovery;
const MAX_FILE: u64 = 1024 * 1024 * 1024;
const MAX_TOTAL: u64 = 4 * MAX_FILE;
const MAX_FILES: usize = 10000;
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Info { id: String, area: String, name: String, size: u64 }
struct Upload { owner: Binding, lease: Weak<AtomicBool>, touched: Instant, info: Info, path: PathBuf, file: Option<ManagedFile>, written: u64, _ownership:super::staging::Staging }
impl Drop for Upload { fn drop(&mut self) { drop(self.file.take()); } }
pub(super) struct Store { root: PathBuf, files: ManagedDirectory, uploads: BTreeMap<String, Upload>, recovered:BTreeSet<(String,String)> }
fn io(_: std::io::Error) -> HostError { HostError::new(ErrorCode::Internal, "File storage IO failed") }
fn invalid() -> HostError { HostError::invalid("Invalid file storage request") }
fn conflict() -> HostError { HostError::new(ErrorCode::Conflict, "File storage limit or offset conflict") }
fn missing() -> HostError { HostError::new(ErrorCode::NotFound, "File not found in the caller's storage") }
fn id(value: &str) -> Result<&str> { if uuid::Uuid::parse_str(value).is_ok_and(|id| id.to_string() == value) { Ok(value) } else { Err(invalid()) } }
fn area(value: &str) -> Result<&str> { if matches!(value, "music" | "covers" | "cache" | "logs") { Ok(value) } else { Err(invalid()) } }
fn text<'a>(params: &'a Value, key: &str) -> Result<&'a str> { params[key].as_str().ok_or_else(invalid) }
fn number(params: &Value, key: &str) -> Result<u64> { params[key].as_u64().ok_or_else(invalid) }
impl Store {
    pub(super) fn new(files: ManagedDirectory) -> Self { Self { root:files.root().to_path_buf(), files, uploads: BTreeMap::new(), recovered:BTreeSet::new() } }
    fn folder(&self, owner: &Binding, category: &str) -> Result<PathBuf> {
        area(category)?;
        // The parent is the host-selected application data directory, never an RPC argument.
        self.files.ensure_directory(&self.root).map_err(io)?;
        let owner_root = self.root.join(format!("{:x}", Sha256::digest(owner.plugin_id.as_bytes())));
        self.files.ensure_directory(&owner_root).map_err(io)?;
        let folder = owner_root.join(category); self.files.ensure_directory(&folder).map_err(io)?; Ok(folder)
    }
    fn info(&self, owner: &Binding, category: &str, file_id: &str) -> Result<(PathBuf, Info)> {
        let folder = self.folder(owner, category)?; let file_id = id(file_id)?;
        let path = folder.join(format!("{file_id}.json"));
        if !self.files.exists(&path).map_err(io)? { return Err(missing()); }
        self.files.metadata(&path).map_err(io)?;
        let mut bytes = Vec::new(); self.files.open(&path).map_err(io)?.take(4097).read_to_end(&mut bytes).map_err(io)?;
        if bytes.len() > 4096 { return Err(invalid()); }
        let info: Info = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
        if info.id != file_id || info.area != category || info.size > MAX_FILE { return Err(invalid()); }
        let blob = folder.join(format!("{file_id}.blob")); self.files.metadata(&blob).map_err(io)?;
        if self.files.metadata(&blob).map_err(io)?.len() != info.size { return Err(invalid()); }
        Ok((blob, info))
    }
    fn list(&self, owner: &Binding, category: &str) -> Result<Vec<Info>> {
        let folder = self.folder(owner, category)?; let mut items = Vec::new();
        for entry in self.files.read_dir(&folder).map_err(io)? {
            let entry = entry.map_err(io)?; let path = entry.path();
            if path.extension().and_then(|v| v.to_str()) != Some("json") { continue; }
            let file_id = path.file_stem().and_then(|v| v.to_str()).ok_or_else(invalid)?;
            items.push(self.info(owner, category, file_id)?.1);
            if items.len() > MAX_FILES { return Err(conflict()); }
        }
        items.sort_by(|left, right| left.id.cmp(&right.id)); Ok(items)
    }
    fn prune(&mut self) {
        self.uploads.retain(|_, upload| upload.touched.elapsed() < Duration::from_secs(600) && upload.lease.upgrade().is_some_and(|v| v.load(Ordering::Acquire)));
    }
    pub(super) fn dispatch(&mut self, method: &str, params: &Value, owner: &Binding, lease: Weak<AtomicBool>, check: &dyn Fn() -> Result<()>) -> Result<Value> {
        check()?; self.prune();
        if self.files.check().is_err(){self.uploads.clear();return Err(HostError::new(ErrorCode::ServiceUnavailable,"File operations dependency is unavailable"));}
        self.files.ensure_directory(&self.root).map_err(io)?;
        let gate=self.files.open_rw(&self.root.join(".mono-storage.lock"),true,false).map_err(io)?;
        gate.try_lock().map_err(|_|HostError::new(ErrorCode::Conflict,"File storage is busy in another process"))?;
        check()?;
        for category in ["music","covers","cache","logs"]{
            let key=(owner.plugin_id.clone(),category.to_string());
            if !self.recovered.contains(&key){
                let folder=self.folder(owner,category)?;
                recovery::recover(&self.files,&folder,category,check)?;
                super::staging::recover_once(&self.files,&folder).map_err(io)?;
                self.recovered.insert(key);
            }
        }
        match method {
            "begin" => {
                let category = area(text(params, "area")?)?; let name = text(params, "name")?; let size = number(params, "size")?;
                if name.is_empty() || name.chars().count() > 255 || name.contains(['/', '\\', '\0']) || size > MAX_FILE { return Err(invalid()); }
                let own_uploads: Vec<_> = self.uploads.values().filter(|upload| upload.owner.plugin_id == owner.plugin_id).collect();
                if self.uploads.len() >= 32 || own_uploads.len() >= 4 { return Err(conflict()); }
                let mut total = own_uploads.iter().map(|upload| upload.info.size).sum::<u64>(); let mut count = own_uploads.len();
                for category in ["music", "covers", "cache", "logs"] { for info in self.list(owner, category)? { total += info.size; count += 1; } }
                if total + size > MAX_TOTAL || count >= MAX_FILES { return Err(conflict()); }
                let folder = self.folder(owner, category)?; let upload_id = uuid::Uuid::new_v4().to_string();
                check()?;
                let (ownership,file)=super::staging::Staging::create(&self.files,&folder).map_err(io)?;
                let path=ownership.path().to_path_buf();
                self.uploads.insert(upload_id.clone(), Upload { owner: owner.clone(), lease, touched: Instant::now(), info: Info { id: uuid::Uuid::new_v4().to_string(), area: category.into(), name: name.into(), size }, path, file: Some(file), written: 0, _ownership:ownership });
                Ok(json!({"uploadId":upload_id}))
            },
            "writeChunk" | "commit" | "abort" => {
                let upload_id = id(text(params, "uploadId")?)?;
                let upload = self.uploads.get_mut(upload_id).ok_or_else(missing)?;
                if upload.owner.plugin_id != owner.plugin_id || upload.owner.instance_id != owner.instance_id || upload.owner.revision != owner.revision { return Err(missing()); }
                upload.touched = Instant::now();
                if method == "abort" { self.uploads.remove(upload_id); return Ok(Value::Null); }
                if method == "writeChunk" {
                    let encoded = text(params, "dataBase64")?;
                    if encoded.len() > 43692 { return Err(invalid()); }
                    let bytes = STANDARD.decode(encoded).map_err(|_| invalid())?;
                    if bytes.is_empty() || bytes.len() > 32768 || STANDARD.encode(&bytes) != encoded { return Err(invalid()); }
                    if number(params, "offset")? != upload.written || upload.written + bytes.len() as u64 > upload.info.size { return Err(conflict()); }
                    check()?;
                    // A failed write invalidates the entire upload; partial IO is never replayed.
                    if let Err(error) = upload.file.as_mut().unwrap().write_all(&bytes) { self.uploads.remove(upload_id); return Err(io(error)); }
                    upload.written += bytes.len() as u64; return Ok(json!({"written":upload.written}));
                }
                if upload.written != upload.info.size { return Err(conflict()); }
                check()?; upload.file.as_ref().unwrap().sync_all().map_err(io)?;
                let mut upload = self.uploads.remove(upload_id).unwrap();
                let folder = upload.path.parent().ok_or_else(invalid)?;
                let metadata = folder.join(format!("{}.meta-part", upload.info.id));
                let mut file = self.files.create_new(&metadata).map_err(io)?;
                let bytes = serde_json::to_vec(&upload.info).map_err(|_| invalid())?;
                if let Err(error) = file.write_all(&bytes).and_then(|_| file.sync_all()) { drop(file); let _ = self.files.remove_file(&metadata); return Err(io(error)); }
                drop(file);
                drop(upload.file.take());
                let blob = folder.join(format!("{}.blob", upload.info.id));
                let marker = folder.join(format!("{}.json", upload.info.id));
                let mut moved = false;
                let result = (|| {
                    check()?;
                    if self.files.exists(&blob).map_err(io)? || self.files.exists(&marker).map_err(io)? { return Err(conflict()); }
                    self.files.rename(&upload.path, &blob).map_err(io)?; moved = true;
                    self.files.rename(&metadata, &marker).map_err(io)?;
                    Ok(json!(upload.info))
                })();
                if result.is_err() { let _ = self.files.remove_file(&metadata); if moved { let _ = self.files.remove_file(&blob); } }
                result
            },
            "list" => {
                let items = self.list(owner, text(params, "area")?)?;
                let offset = number(params, "offset")? as usize; let limit = number(params, "limit")? as usize;
                if offset > MAX_FILES || !(1..=100).contains(&limit) { return Err(invalid()); }
                Ok(json!({"files":items.iter().skip(offset).take(limit).collect::<Vec<_>>(),"total":items.len()}))
            },
            "stat" | "readChunk" | "delete" => {
                let category = text(params, "area")?; let file_id = text(params, "id")?;
                let found = self.info(owner, category, file_id);
                if method == "delete" && found.as_ref().is_err_and(|error| error.code == ErrorCode::NotFound) { return Ok(json!(false)); }
                let (path, info) = found?;
                if method == "stat" { return Ok(json!(info)); }
                if method == "delete" {
                    let folder = self.folder(owner, category)?;
                    let marker = folder.join(format!("{file_id}.json"));
                    let tombstone = folder.join(format!("{file_id}.delete-part"));
                    check()?;
                    if self.files.exists(&tombstone).map_err(io)? { return Err(conflict()); }
                    self.files.rename(&marker, &tombstone).map_err(io)?;
                    if let Err(error) = self.files.remove_file(&path) { let _ = self.files.rename(&tombstone, &marker); return Err(io(error)); }
                    let _ = self.files.remove_file(&tombstone);
                    return Ok(json!(true));
                }
                let offset = number(params, "offset")?; let max = number(params, "maxBytes")?;
                if offset > info.size || !(1..=32768).contains(&max) { return Err(invalid()); }
                let mut file = self.files.open(&path).map_err(io)?; file.seek(SeekFrom::Start(offset)).map_err(io)?;
                let mut bytes = vec![0; max.min(info.size - offset) as usize]; file.read_exact(&mut bytes).map_err(io)?;
                check()?; let next = offset + bytes.len() as u64;
                Ok(json!({"dataBase64":STANDARD.encode(bytes),"nextOffset":next,"eof":next==info.size}))
            },
            _ => Err(HostError::new(ErrorCode::NotFound, "Unknown file storage method")),
        }
    }
}

#[cfg(test)]
#[test]
fn private_cache_survives_player_cleanup_and_is_isolated_by_plugin() {
    use std::sync::Arc;
    use crate::plugin_host::{cache_host_service::files, file_operations::worker_scope};
    let temp = std::env::temp_dir().join(format!("mono-private-cache-{}", uuid::Uuid::new_v4()));
    let root = temp.clone();
    #[cfg(windows)]
    let root = root.join("deep-install-path".repeat(8));
    let cache = root.join("cache");
    let public = files::mono_cache_dir(&cache).join("cover-thumbnails");
    std::fs::create_dir_all(&public).unwrap();
    std::fs::write(public.join("example.jpg"), b"test").unwrap();
    let lease = Arc::new(AtomicBool::new(true));
    let mut store = Store::new(worker_scope(root.join("storage-files"), Arc::downgrade(&lease)));
    let mut call = |plugin: &str, method: &str, params: Value| {
        let owner = Binding { plugin_id: plugin.into(), instance_id: "test".into(), revision: "1".into() };
        store.dispatch(method, &params, &owner, Arc::downgrade(&lease), &|| Ok(()))
    };
    let upload = call("a", "begin", json!({"area":"cache","name":"sample","size":3})).unwrap();
    call("a", "writeChunk", json!({"uploadId":upload["uploadId"],"offset":0,"dataBase64":"YWJj"})).unwrap();
    let saved = call("a", "commit", upload).unwrap();
    let key = json!({"area":"cache","id":saved["id"]});
    assert_eq!(call("b", "stat", key.clone()).unwrap_err().code, ErrorCode::NotFound);
    assert_eq!(call("b", "delete", key.clone()).unwrap(), false);
    let result = files::clear_cache_files_checked(&cache, &[], || Ok::<_, ()>(())).unwrap();
    assert_eq!(result.removed_files, 1);
    let chunk = call("a", "readChunk", json!({"area":"cache","id":saved["id"],"offset":0,"maxBytes":3})).unwrap();
    assert_eq!(chunk["dataBase64"], "YWJj");
    assert_eq!(call("a", "delete", key).unwrap(), true);
    drop(store);
    std::fs::remove_dir_all(temp).unwrap();
}
