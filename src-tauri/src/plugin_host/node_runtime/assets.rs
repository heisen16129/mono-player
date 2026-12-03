use crate::plugin_host::storage_files::{local as fs,LocalFile as File};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use sha2::{Digest,Sha256};
use std::{io::Read,path::{Path,PathBuf}};
pub(crate) struct Assets{pub(super) binary:PathBuf,pub(super) host:PathBuf}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Pinned Node runtime assets are unavailable or invalid")}
fn hash_file(path:&Path,limit:u64)->Result<String>{
 let metadata=fs::symlink_metadata(path).map_err(|_|unavailable())?;if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len()>limit{return Err(unavailable());}
 let mut input=File::read(path).map_err(|_|unavailable())?;let mut digest=Sha256::new();let mut chunk=[0u8;65536];let mut total=0;
 loop{let size=input.read(&mut chunk).map_err(|_|unavailable())?;if size==0{break;}total+=size as u64;if total>limit{return Err(unavailable());}digest.update(&chunk[..size]);}Ok(format!("{:x}",digest.finalize()))
}
impl Assets{
 pub(crate) fn for_app(app:&tauri::AppHandle)->Result<Self>{
  use tauri::Manager;
  let platform=if cfg!(windows){"win32"}else if cfg!(target_os="macos"){"darwin"}else{"linux"};
  let root=if cfg!(debug_assertions){Path::new(env!("CARGO_MANIFEST_DIR")).parent().ok_or_else(unavailable)?.join(format!(".reference/plugin-node-runtime/current-{platform}"))}
   else{app.path().resource_dir().map_err(|_|unavailable())?.join("plugin-node-runtime/current")};
  Self::load(&root)
 }
 pub(crate) fn load(root:&Path)->Result<Self>{
  let target=runtime_target()?;
  let metadata=fs::symlink_metadata(root).map_err(|_|unavailable())?;if !metadata.is_dir() || metadata.file_type().is_symlink(){return Err(unavailable());}
  let catalog:serde_json::Value=serde_json::from_str(include_str!("../../../../src/plugins/node-runtime/resources/runtime.json")).map_err(|_|unavailable())?;
  let pin=catalog.get(target).ok_or_else(unavailable)?;
  let metadata_path=root.join("runtime.json");let metadata=fs::symlink_metadata(&metadata_path).map_err(|_|unavailable())?;if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len()>8192{return Err(unavailable());}
  let mut encoded=Vec::new();File::read(metadata_path).map_err(|_|unavailable())?.take(8193).read_to_end(&mut encoded).map_err(|_|unavailable())?;if encoded.len()>8192{return Err(unavailable());}
  let actual:serde_json::Value=serde_json::from_slice(&encoded).map_err(|_|unavailable())?;
  for (key,value) in pin.as_object().ok_or_else(unavailable)?{if actual.get(key)!=Some(value){return Err(unavailable());}}
  if actual.as_object().map(|map|map.len())!=pin.as_object().map(|map|map.len()+1){return Err(unavailable());}
  let binary=root.join(if cfg!(windows){"node.exe"}else{"node"});let host=root.join("host.mjs");
  #[cfg(unix)]{
   use std::os::unix::fs::PermissionsExt;
   if fs::symlink_metadata(&binary).map_err(|_|unavailable())?.permissions().mode()&0o111==0{return Err(HostError::new(ErrorCode::ServiceUnavailable,"Packaged Node runtime is not executable; prepare runtime assets on the target platform"));}
  }
  if hash_file(&binary,128*1024*1024)?!=pin["sha256"].as_str().ok_or_else(unavailable)? || hash_file(&host,1024*1024)?!=actual["hostSha256"].as_str().ok_or_else(unavailable)?{return Err(unavailable());}
  if hash_file(&root.join("LICENSE"),1024*1024)?!=pin["licenseSha256"].as_str().ok_or_else(unavailable)?{return Err(unavailable());}
  Ok(Self{binary:fs::canonicalize(binary).map_err(|_|unavailable())?,host:fs::canonicalize(host).map_err(|_|unavailable())?})
 }
}

fn runtime_target()->Result<&'static str>{
 match (std::env::consts::OS,std::env::consts::ARCH){
  ("windows","x86_64")=>Ok("win-x64"),
  ("linux","x86_64") if cfg!(target_env="gnu")=>Ok("linux-x64"),
  ("linux","aarch64") if cfg!(target_env="gnu")=>Ok("linux-arm64"),
  ("macos","x86_64")=>Ok("darwin-x64"),
  ("macos","aarch64")=>Ok("darwin-arm64"),
  _=>Err(HostError::new(ErrorCode::Unsupported,"Unsupported platform for the pinned Node runtime")),
 }
}

