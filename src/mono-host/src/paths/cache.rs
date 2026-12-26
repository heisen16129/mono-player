use std::{path::{Path,PathBuf},sync::{Mutex,OnceLock}};
#[derive(Clone)]
pub struct HostPaths{root:PathBuf,default_cache:PathBuf}
impl HostPaths{
    pub fn download_dir(&self)->std::io::Result<std::path::PathBuf>{dirs::download_dir().ok_or_else(||std::io::Error::other("Downloads directory unavailable"))}
pub fn new(root:PathBuf,default_cache:PathBuf)->Self{Self{root,default_cache}}}
pub fn data(paths:&HostPaths)->std::io::Result<PathBuf>{Ok(paths.root.clone())}
pub fn default_cache(paths:&HostPaths)->std::io::Result<PathBuf>{Ok(paths.default_cache.clone())}
pub fn plugin_data(paths:&HostPaths,id:&str)->std::io::Result<PathBuf>{super::from_root(&paths.root,id)}
const CACHE_LOCATION_FILE: &str = "cache-location.json";
const CACHE_LOCATION_MARKER: &str = ".mono-cache-directory-v1";
const CACHE_MARKER_CONTENT: &str = "Mono Player managed cache root v1";
static ACTIVE_CACHES: OnceLock<Mutex<std::collections::BTreeMap<PathBuf,PathBuf>>> = OnceLock::new();

pub fn configured_cache(paths: &HostPaths) -> std::io::Result<PathBuf> {
    let default = default_cache(paths)?;
    let file = data(paths)?.join(CACHE_LOCATION_FILE);
    Ok(read_cache_choice(&file).unwrap_or(default))
}

fn read_cache_choice(file:&Path)->Option<PathBuf>{
    let raw=crate::plugin_host::storage_files::local::read_to_string(file).ok()?;
    let path=serde_json::from_str::<Option<String>>(&raw).ok().flatten().map(PathBuf::from)?;
    path.is_absolute().then_some(path)
}

fn valid_custom_cache(path:&Path)->bool{
    use crate::plugin_host::storage_files::local as fs;
    fs::is_dir(path) && fs::read_to_string(path.join(CACHE_LOCATION_MARKER)).is_ok_and(|marker|marker==CACHE_MARKER_CONTENT)
}

/// The running process pins one cache root. A settings change applies at the
/// next start, so an existing decoder or downloader cannot switch mid-file.
pub fn cache(paths: &HostPaths) -> std::io::Result<PathBuf> {
    let root=data(paths)?;
    let caches=ACTIVE_CACHES.get_or_init(||Mutex::new(std::collections::BTreeMap::new()));
    let mut caches=caches.lock().map_err(|_|std::io::Error::other("Cache directory lock unavailable"))?;
    if let Some(path)=caches.get(&root){return Ok(path.clone());}
    let default=default_cache(paths)?;
    let configured=configured_cache(paths)?;
    let selected=if configured==default || valid_custom_cache(&configured){configured}else{
        eprintln!("[cache] Selected cache directory unavailable; using default for this session");
        default
    };
    caches.insert(root,selected.clone());
    Ok(selected)
}

/// Called only from the authorized system cache settings service. A marker
/// outside mono-cache keeps cache clearing from ever taking over unrelated data.
pub fn save_cache_directory(paths:&HostPaths,selected:Option<&str>)->Result<(),String>{
    save_cache_directory_at(&data(paths).map_err(|e|e.to_string())?,&default_cache(paths).map_err(|e|e.to_string())?,selected)
}

pub fn save_cache_directory_at(root:&Path, default:&Path, selected:Option<&str>)->Result<(),String>{
    use crate::plugin_host::storage_files::local as fs;
    let canonical_default=fs::canonicalize(default).unwrap_or_else(|_|default.to_owned());
    let choice=if let Some(selected)=selected.filter(|value|!value.trim().is_empty()){
        let requested=Path::new(selected.trim());
        if !requested.is_absolute() || requested.parent().is_none(){return Err("请选择专用的绝对缓存文件夹，不要选择磁盘根目录。".into());}
        if !fs::is_dir(requested){return Err("所选缓存文件夹不存在或不可访问。".into());}
        let path=fs::canonicalize(requested).map_err(|e|e.to_string())?;
        if path==canonical_default{None}else{
            let data_root=fs::canonicalize(root).unwrap_or_else(|_|root.to_owned());
            if path==data_root || ["database","plugin-packages","plugin-data","storage-files"].iter().any(|segment|path.starts_with(data_root.join(segment))){
                return Err("缓存位置不能覆盖曲库、插件包或插件持久数据目录。".into());
            }
            let marker=path.join(CACHE_LOCATION_MARKER);
            if fs::try_exists(&marker).map_err(|e|e.to_string())?{
                if !valid_custom_cache(&path){return Err("所选目录的缓存标记无效。".into());}
            }else{
                let existing=path.join("mono-cache");
                if fs::try_exists(&existing).map_err(|e|e.to_string())? && fs::read_dir(&existing).map_err(|e|e.to_string())?.next().is_some(){
                    return Err("所选目录已有同名缓存文件夹，请选择空的专用位置。".into());
                }
                fs::write(&marker,CACHE_MARKER_CONTENT.as_bytes()).map_err(|e|e.to_string())?;
            }
            Some(path.to_str().ok_or("缓存路径不能编码为文本")?.to_owned())
        }
    }else{None};
    fs::create_dir_all(root).map_err(|e|e.to_string())?;
    fs::write(root.join(CACHE_LOCATION_FILE),&serde_json::to_vec(&choice).map_err(|e|e.to_string())?).map_err(|e|e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_location_save_restore_and_protect_unrelated_files() {
        let fixture=std::env::temp_dir().join(format!("mono-cache-test-{}",uuid::Uuid::new_v4()));
        let data_root=fixture.join("data");let default=data_root.join("cache");let custom=fixture.join("new-cache");
        let protected=fixture.join("unrelated");let plugin=data_root.join("plugin-data/org.mono.fixture");
        for dir in [&default,&custom,&protected.join("mono-cache"),&plugin]{std::fs::create_dir_all(dir).unwrap();}
        let user_file=protected.join("mono-cache/do-not-delete.txt");std::fs::write(&user_file,b"fixture").unwrap();
        assert!(save_cache_directory_at(&data_root,&default,protected.to_str()).is_err());
        assert!(user_file.is_file());
        assert!(save_cache_directory_at(&data_root,&default,plugin.to_str()).is_err());
        save_cache_directory_at(&data_root,&default,custom.to_str()).unwrap();
        let configured=read_cache_choice(&data_root.join(CACHE_LOCATION_FILE)).unwrap();
        assert_eq!(configured,std::fs::canonicalize(&custom).unwrap());assert!(valid_custom_cache(&configured));
        save_cache_directory_at(&data_root,&default,None).unwrap();
        assert!(read_cache_choice(&data_root.join(CACHE_LOCATION_FILE)).is_none());
        assert!(user_file.is_file());assert!(custom.exists());
        // Only remove this uniquely-created synthetic test tree.
        std::fs::remove_dir_all(fixture).unwrap();
    }
}
