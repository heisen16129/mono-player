//! Data paths and portable migration owned by the business host.
use std::{io, path::{Path, PathBuf}, sync::OnceLock};

#[cfg(windows)]
mod migration;

static PORTABLE: OnceLock<PathBuf> = OnceLock::new();

pub fn portable() -> Option<&'static Path> {
    PORTABLE.get().map(PathBuf::as_path)
}

pub fn root_or(default: impl FnOnce() -> PathBuf) -> PathBuf {
    portable().map(Path::to_owned).unwrap_or_else(default)
}

pub fn from_root(root:&Path, plugin_id:&str) -> io::Result<PathBuf> {
    if !crate::identifiers::valid_name(plugin_id) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid plugin ID"));
    }
    Ok(root.join("plugin-data").join(plugin_id))
}

pub fn database(root:&Path) -> PathBuf {
    if portable()==Some(root) { root.join("database") } else { root.to_owned() }
}

pub struct PreparedPaths {
    pub root: PathBuf,
    pub portable: bool,
}

/// Only the actual host resolves and migrates data. The caller supplies its
/// executable and optional development root; no dependency on Tauri paths
/// or windows, and no access to the CLI/desktop client's private state.
#[cfg(windows)]
pub fn prepare(id:&str, executable:&Path, development_root:Option<&Path>) -> io::Result<PreparedPaths> {
    use std::io::Error;
    if !crate::identifiers::valid_name(id) { return Err(Error::other("无效的应用数据标识")); }
    let roaming=dirs::data_dir().ok_or_else(|| Error::other("无法定位 Roaming 目录"))?.join(id);
    let local=dirs::data_local_dir().ok_or_else(|| Error::other("无法定位 Local 目录"))?.join(id);
    let mut install=executable.parent().ok_or_else(|| Error::other("缺少程序目录"))?;
    if executable.file_stem()==Some("web_host".as_ref()) && install.ends_with("examples") {
        install=install.parent().unwrap_or(install);
    }
    let selected = if let Some(project)=development_root {
        let base=project.join("data");
        std::fs::create_dir_all(&base)?;
        migration::select_root(&base.join(id),&roaming,&local)?
    } else {
        migration::select(install,&roaming,&local)?
    };
    match selected {
        Some(root)=>{
            PORTABLE.set(root.clone()).map_err(|_| Error::other("重复初始化数据目录"))?;
            Ok(PreparedPaths{root,portable:true})
        },
        None=>Ok(PreparedPaths{root:roaming,portable:false}),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn plugin_data_is_scoped_to_shared_root() {
        let root=Path::new("fixture-host-data");
        assert_eq!(from_root(root,"org.mono.stem-separation").unwrap(),root.join("plugin-data/org.mono.stem-separation"));
        assert!(from_root(root,"../other").is_err());
        assert!(from_root(root,"C:/Windows").is_err());
    }
}

mod cache;
pub use cache::{HostPaths,data,default_cache,plugin_data,configured_cache,cache,save_cache_directory,save_cache_directory_at};
