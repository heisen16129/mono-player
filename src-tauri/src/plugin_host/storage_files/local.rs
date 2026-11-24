//! Exact-file adapters for host-owned native operations; never exposed as path-taking Remote APIs.
use super::TaskFiles;
use std::{io::{self,Read},path::Path};
fn scope(path:&Path)->io::Result<TaskFiles>{TaskFiles::read_scope(path.parent().ok_or(io::ErrorKind::InvalidInput)?.to_path_buf())}
pub(crate) use std::fs::Metadata;
pub(crate) fn symlink_metadata(path:impl AsRef<Path>)->io::Result<Metadata>{let path=path.as_ref();scope(path)?.inspect(path)}
pub(crate) fn create_dir(path:impl AsRef<Path>)->io::Result<()>{let path=path.as_ref();scope(path)?.create_directory_new(path)}
pub(crate) fn remove_dir(path:impl AsRef<Path>)->io::Result<()>{let path=path.as_ref();scope(path)?.remove_directory(path)}
pub(crate) fn remove_dir_all(path:impl AsRef<Path>)->io::Result<()>{let path=path.as_ref();scope(path)?.remove_tree(path)}
pub(crate) fn try_exists(path:impl AsRef<Path>)->io::Result<bool>{match symlink_metadata(path){Ok(_)=>Ok(true),Err(error) if error.kind()==io::ErrorKind::NotFound=>Ok(false),Err(error)=>Err(error)}}
pub(crate) fn rename(from:impl AsRef<Path>,to:impl AsRef<Path>)->io::Result<()>{let from=from.as_ref();scope(from)?.rename(from,to.as_ref())}
pub(crate) fn read_dir(path:impl AsRef<Path>)->io::Result<super::local_handles::LocalEntries>{super::local_handles::LocalEntries::open(path)}
pub(crate) fn read(path:impl AsRef<Path>)->io::Result<Vec<u8>>{
    let path=path.as_ref();let files=scope(path)?;let mut data=Vec::new();
    files.open(path)?.take(64*1024*1024+1).read_to_end(&mut data)?;
    if data.len()>64*1024*1024{return Err(io::Error::new(io::ErrorKind::InvalidData,"Resource exceeds size limit"));}Ok(data)
}
pub(crate) fn read_to_string(path:impl AsRef<Path>)->io::Result<String>{let path=path.as_ref();scope(path)?.read_text(path,2*1024*1024)}
pub(crate) fn write(path:impl AsRef<Path>,data:impl AsRef<[u8]>)->io::Result<()>{let path=path.as_ref();scope(path)?.replace(path,data.as_ref())}
pub(crate) fn create_dir_all(path:impl AsRef<Path>)->io::Result<()>{TaskFiles::new(path.as_ref().to_path_buf()).map(|_|())}
pub(crate) fn metadata(path:impl AsRef<Path>)->io::Result<std::fs::Metadata>{let path=path.as_ref();scope(path)?.metadata(path)}
pub(crate) fn is_file(path:impl AsRef<Path>)->bool{metadata(path).is_ok()}
pub(crate) fn is_dir(path:impl AsRef<Path>)->bool{symlink_metadata(path).is_ok_and(|metadata|metadata.is_dir() && !metadata.file_type().is_symlink())}
pub(crate) fn canonicalize(path:impl AsRef<Path>)->io::Result<std::path::PathBuf>{let path=path.as_ref();scope(path)?.canonicalize(path)}
pub(crate) fn reveal_file(path:&Path)->Result<(),String>{
    let path=canonicalize(path).map_err(|error|error.to_string())?;
    metadata(&path).map_err(|error|error.to_string())?;
    super::super::file_operations::reveal_file(&path)
}
pub(crate) fn remove_file(path:impl AsRef<Path>)->io::Result<()>{let path=path.as_ref();scope(path)?.remove(path)}
pub(crate) fn native_read<T>(path:&Path,operation:impl FnOnce(&Path)->Result<T,String>)->Result<T,String>{scope(path).map_err(|error|error.to_string())?.edit(path,operation)}
pub(crate) fn edit_file<T>(path:&Path,operation:impl FnOnce(&Path)->Result<T,String>)->Result<T,String>{
    let files=scope(path).map_err(|error|error.to_string())?;
    let before=files.metadata(path).map_err(|error|error.to_string())?;
    let mut pending=files.begin().map_err(|error|error.to_string())?;
    let mut input=files.open(path).map_err(|error|error.to_string())?;
    std::io::copy(&mut input,&mut pending).map_err(|error|error.to_string())?;drop(input);
    pending.sync_all().map_err(|error|error.to_string())?;
    let result=files.edit(pending.path(),operation)?;
    let after=files.metadata(path).map_err(|error|error.to_string())?;
    if before.len()!=after.len() || before.modified().ok()!=after.modified().ok(){return Err("File changed during edit".into());}
    pending.set_permissions(before.permissions()).map_err(|error|error.to_string())?;
    pending.replace_into(path).map_err(|error|error.to_string())?;Ok(result)
}
