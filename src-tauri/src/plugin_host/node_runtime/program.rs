use crate::plugin_host::storage_files::{local as fs,LocalFile as File};
use super::admission::PreparedNode;use crate::models::plugin_host::{ErrorCode,HostError,Result};use std::{io::Write,path::{Path,PathBuf}};
pub(crate) struct Program{root:PathBuf,cache:PathBuf,pub(crate) entry:PathBuf}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Node program staging is unavailable")}
impl Program{
 pub(crate) fn materialize(prepared:&PreparedNode,cache:&Path,mut allowed:impl FnMut()->Result<()>)->Result<Self>{
  allowed()?;let metadata=fs::symlink_metadata(cache).map_err(|_|unavailable())?;if !metadata.is_dir() || metadata.file_type().is_symlink(){return Err(unavailable());}
  let cache=fs::canonicalize(cache).map_err(|_|unavailable())?;let root=cache.join(format!("node-{}",uuid::Uuid::new_v4()));fs::create_dir(&root).map_err(|_|unavailable())?;
  let program=Self{entry:root.join(&prepared.entry),root,cache};
  for (path,bytes) in &prepared.files{allowed()?;let target=program.root.join(path);fs::create_dir_all(target.parent().ok_or_else(unavailable)?).map_err(|_|unavailable())?;let mut output=File::open(target,true,true).map_err(|_|unavailable())?;output.write_all(bytes).map_err(|_|unavailable())?;output.sync_all().map_err(|_|unavailable())?;}
  allowed()?;Ok(program)
 }
}
impl Drop for Program{
 fn drop(&mut self){
  // Delete only this host-created UUID directory after checking its resolved
  // parent. Replaced links and unexpected targets remain for manual recovery.
  let Ok(metadata)=fs::symlink_metadata(&self.root)else{return;};if !metadata.is_dir() || metadata.file_type().is_symlink(){return;}
  let Ok(resolved)=fs::canonicalize(&self.root)else{return;};if resolved.parent()!=Some(self.cache.as_path()) || !resolved.file_name().is_some_and(|name|name.to_string_lossy().starts_with("node-")){return;}
  let _=fs::remove_dir_all(resolved);
 }
}

