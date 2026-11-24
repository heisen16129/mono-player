use crate::plugin_host::storage_files::{local as fs,LocalFile as File};
use super::media::MediaReceipt;

use crate::models::plugin_host::{ErrorCode,HostError,Result};
use std::{collections::BTreeMap,path::{Path,PathBuf},sync::{Arc,Mutex,Weak,atomic::{AtomicBool,Ordering}}};
mod journal;

struct Entry{nonce:Option<String>,lease:Mutex<Option<File>>,id:String,parent:PathBuf,directory:PathBuf,created:AtomicBool,foreign:AtomicBool,writing:AtomicBool,held:AtomicBool,live:AtomicBool}
#[derive(Default)]pub(crate) struct Cache{journal:Option<Arc<journal::Journal>>,entries:Mutex<BTreeMap<String,Arc<Entry>>>,closing:AtomicBool}
pub(crate) struct Asset{cache:Weak<Cache>,entry:Arc<Entry>,pub receipt:MediaReceipt}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Media staging is unavailable")}
fn ordinary(metadata:&fs::Metadata)->bool{if metadata.file_type().is_symlink(){return false;}#[cfg(windows)]{use std::os::windows::fs::MetadataExt;if metadata.file_attributes()&0x400!=0{return false;}}true}
impl Cache{
 pub(crate) fn persistent(storage:&crate::plugin_host::storage::domain::Domains,root:PathBuf)->Self{Self{journal:Some(Arc::new(journal::Journal::new(storage,root))),entries:Mutex::default(),closing:AtomicBool::new(false)}}
 fn retire(&self,entry:&Entry){entry.live.store(false,Ordering::Release);let _=self.reap();}
 pub(crate) fn reap(&self)->Result<usize>{
  if self.journal.as_ref().is_some_and(|journal|!journal.initialized()){return Ok(0);}
  let _gate=self.journal.as_ref().map(|journal|journal.gate()).transpose()?;let recovered=if let Some(journal)=&self.journal{let entries=self.entries.lock().map_err(|_|unavailable())?;journal.recover(&entries)?}else{0};
  let entries:Vec<_>=self.entries.lock().map_err(|_|unavailable())?.values().cloned().collect();let mut removed=recovered;
  for entry in entries{if entry.live.load(Ordering::Acquire) || entry.writing.load(Ordering::Acquire) || entry.held.load(Ordering::Acquire){continue;}let gone=if entry.foreign.load(Ordering::Acquire){true}else if entry.created.load(Ordering::Acquire){remove_owned(&entry)}else{matches!(fs::symlink_metadata(&entry.directory),Err(error) if error.kind()==std::io::ErrorKind::NotFound)};if gone{if let Some(journal)=&self.journal{journal.forget(&entry)?;}let mut entries=self.entries.lock().map_err(|_|unavailable())?;if entries.remove(&entry.id).is_some(){removed+=1;}}}Ok(removed)
 }
 pub(crate) fn shutdown(&self){self.closing.store(true,Ordering::Release);if let Ok(entries)=self.entries.lock(){for entry in entries.values(){entry.live.store(false,Ordering::Release);}}let _=self.reap();}
}
fn remove_owned(entry:&Entry)->bool{
 let metadata=match fs::symlink_metadata(&entry.directory){Ok(metadata)=>metadata,Err(error)=>return error.kind()==std::io::ErrorKind::NotFound};if !metadata.is_dir() || !ordinary(&metadata){return false;}let Ok(directory)=fs::canonicalize(&entry.directory)else{return false;};if directory.parent()!=Some(entry.parent.as_path()) || directory.file_name().and_then(|name|name.to_str())!=Some(&format!("media-{}",entry.id)){return false;}
 let Ok(items)=fs::read_dir(&directory)else{return false;};let mut files=Vec::new();let mut marker=false;for item in items{let Ok(item)=item else{return false;};let name=item.file_name();if name=="owner.lock" && entry.nonce.is_some(){if !metadata_marker(entry,&item.path()){return false;}marker=true;continue;}if name!="media.part" && name!="media.data"{return false;}let Ok(metadata)=fs::symlink_metadata(item.path())else{return false;};if !metadata.is_file() || !ordinary(&metadata){return false;}files.push(item.path());}
 if entry.nonce.is_some(){if !marker{return files.is_empty() && fs::remove_dir(directory).is_ok();}let Ok(mut lease)=entry.lease.lock()else{return false;};if lease.is_none(){let Ok(file)=journal::open_lease(entry)else{return false;};*lease=Some(file);}let Some(file)=lease.as_mut()else{return false;};if !journal::matches_marker(file,entry){return false;}}
 for file in files{if fs::remove_file(file).is_err(){return false;}}if entry.nonce.is_some(){let Ok(mut lease)=entry.lease.lock()else{return false;};lease.take();if fs::remove_file(directory.join("owner.lock")).is_err(){return false;}}fs::remove_dir(directory).is_ok()
}
fn metadata_marker(entry:&Entry,path:&Path)->bool{let Ok(metadata)=fs::symlink_metadata(path)else{return false;};entry.nonce.is_some() && metadata.is_file() && ordinary(&metadata) && metadata.len()==36}
impl Asset{pub(crate) fn path(&self)->Result<PathBuf>{if !self.entry.live.load(Ordering::Acquire){return Err(unavailable());}let metadata=fs::symlink_metadata(&self.entry.directory).map_err(|_|unavailable())?;if !metadata.is_dir() || !ordinary(&metadata) || fs::canonicalize(&self.entry.directory).map_err(|_|unavailable())?.parent()!=Some(self.entry.parent.as_path()){return Err(unavailable());}let path=self.entry.directory.join("media.data");let metadata=fs::symlink_metadata(&path).map_err(|_|unavailable())?;if !metadata.is_file() || !ordinary(&metadata) || metadata.len()!=self.receipt.bytes as u64{return Err(unavailable());}Ok(path)}}
impl Drop for Asset{fn drop(&mut self){self.entry.held.store(false,Ordering::Release);if let Some(cache)=self.cache.upgrade(){cache.retire(&self.entry);}else if self.entry.nonce.is_none(){let _=remove_owned(&self.entry);}}}
impl Drop for Cache{fn drop(&mut self){self.shutdown();}}

