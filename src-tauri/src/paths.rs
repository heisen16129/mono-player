//! Decide once, before any window or database opens.
use std::{
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};
use tauri::{
    path::PathResolver, utils::config::WindowConfig, Manager, Runtime, WebviewWindowBuilder,
};

#[cfg(windows)]
mod migration;

static PORTABLE: OnceLock<PathBuf> = OnceLock::new();

pub(crate) fn portable() -> Option<&'static Path> {
    PORTABLE.get().map(PathBuf::as_path)
}

pub(crate) fn data<R: Runtime>(paths: &PathResolver<R>) -> tauri::Result<PathBuf> {
    portable().map_or_else(|| paths.app_data_dir(), |root| Ok(root.to_owned()))
}

/// Host-owned plugin data follows the same data root as the installed package catalog.
pub(crate) fn plugin_data<R: Runtime>(paths: &PathResolver<R>, plugin_id: &str) -> std::io::Result<PathBuf> {
    plugin_data_at(&data(paths).map_err(std::io::Error::other)?, plugin_id)
}

fn plugin_data_at(root: &Path, plugin_id: &str) -> std::io::Result<PathBuf> {
    if !crate::plugin_host::manifest::valid_name(plugin_id) {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput,"Invalid plugin ID"));
    }
    Ok(root.join("plugin-data").join(plugin_id))
}

pub(crate) fn default_cache<R: Runtime>(paths: &PathResolver<R>) -> tauri::Result<PathBuf> {
    portable().map_or_else(|| paths.app_cache_dir(), |root| Ok(root.join("cache")))
}

const CACHE_LOCATION_FILE: &str = "cache-location.json";
const CACHE_LOCATION_MARKER: &str = ".mono-cache-directory-v1";
const CACHE_MARKER_CONTENT: &str = "Mono Player managed cache root v1";
static ACTIVE_CACHES: OnceLock<Mutex<std::collections::BTreeMap<PathBuf,PathBuf>>> = OnceLock::new();

pub(crate) fn configured_cache<R: Runtime>(paths: &PathResolver<R>) -> tauri::Result<PathBuf> {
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
pub(crate) fn cache<R: Runtime>(paths: &PathResolver<R>) -> tauri::Result<PathBuf> {
    let root=data(paths)?;
    let caches=ACTIVE_CACHES.get_or_init(||Mutex::new(std::collections::BTreeMap::new()));
    let mut caches=caches.lock().map_err(|_|tauri::Error::Io(std::io::Error::other("Cache directory lock unavailable")))?;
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
pub(crate) fn save_cache_directory<R: Runtime>(paths:&PathResolver<R>,selected:Option<&str>)->Result<(),String>{
    save_cache_directory_at(&data(paths).map_err(|e|e.to_string())?,&default_cache(paths).map_err(|e|e.to_string())?,selected)
}

fn save_cache_directory_at(root:&Path, default:&Path, selected:Option<&str>)->Result<(),String>{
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

pub(crate) fn database(root: &Path) -> PathBuf {
    if portable() == Some(root) {
        root.join("database")
    } else {
        root.to_owned()
    }
}

// Tauri 2.8 only exposes the WebView2 data directory on the window builder.
pub(crate) fn defer_windows(config: &mut tauri::Config) -> Vec<WindowConfig> {
    if portable().is_none() {
        return Vec::new();
    }
    config
        .app
        .windows
        .iter_mut()
        .filter(|w| w.create)
        .map(|w| {
            let window = w.clone();
            w.create = false;
            window
        })
        .collect()
}

pub(crate) fn webview<R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'_, R, M>,
) -> WebviewWindowBuilder<'_, R, M> {
    match portable() {
        Some(root) => builder.data_directory(root.join("webview")),
        None => builder,
    }
}

#[cfg(windows)]
fn notify(desktop: bool, message: &str) {
    if !desktop {
        eprintln!("Mono Player: {message}");
        return;
    }
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONWARNING, MB_OK};
    let text: Vec<_> = message.encode_utf16().chain([0]).collect();
    let title: Vec<_> = "Mono Player".encode_utf16().chain([0]).collect();
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            MB_OK | MB_ICONWARNING,
        );
    }
}

#[cfg(windows)]
pub(crate) fn prepare(id: &str, desktop: bool) -> std::io::Result<PathBuf> {
    use std::io::Error;
    let roaming = dirs::data_dir()
        .ok_or_else(|| Error::other("无法定位 Roaming 目录"))?
        .join(id);
    let exe = std::env::current_exe()?;
    let mut install = exe.parent().ok_or_else(|| Error::other("缺少程序目录"))?;
    if exe.file_stem() == Some("web_host".as_ref()) && install.ends_with("examples") {
        install = install.parent().unwrap_or(install);
    }
    let local = dirs::data_local_dir()
        .ok_or_else(|| Error::other("无法定位 Local 目录"))?
        .join(id);
    let portable_data = if cfg!(debug_assertions) {
        // Keep development data on the checkout's volume, never under Cargo's
        // disposable target/. Distinct application IDs retain isolated stores.
        if !crate::plugin_host::manifest::valid_name(id) {
            return Err(Error::other("无效的应用数据标识"));
        }
        let project = Path::new(env!("CARGO_MANIFEST_DIR")).parent()
            .ok_or_else(|| Error::other("缺少开发项目目录"))?;
        let base = project.join("data");
        std::fs::create_dir_all(&base)?;
        migration::select_root(&base.join(id), &roaming, &local)?
    } else {
        migration::select(install, &roaming, &local)?
    };
    match portable_data {
        Some(root) => {
            PORTABLE
                .set(root.clone())
                .map_err(|_| Error::other("重复初始化数据目录"))?;
            return Ok(root);
        }
        None => notify(
            desktop,
            "安装目录不可写或已有其他 data 目录。本次继续使用原来的 AppData 数据目录。",
        ),
    }
    Ok(roaming)
}

#[cfg(windows)]
pub(crate) fn prepare_host(id: &str, desktop: bool) -> bool {
    if let Err(error) = prepare(id, desktop) {
        notify(
            desktop,
            &format!("无法安全打开数据目录，已停止启动。\n{error}"),
        );
        return false;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn own_plugin_data_uses_host_root_and_rejects_traversal() {
        let root=Path::new("fixture-host-data");
        assert_eq!(plugin_data_at(root,"org.mono.stem-separation").unwrap(),root.join("plugin-data/org.mono.stem-separation"));
        assert!(plugin_data_at(root,"../other").is_err());
        assert!(plugin_data_at(root,"C:/Windows").is_err());
    }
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
