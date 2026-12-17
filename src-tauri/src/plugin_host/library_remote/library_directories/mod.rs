use crate::plugin_host::library_remote::models::library_directories::PreparedDirectories;
use crate::plugin_host::library_remote::repository::library_domain;
use crate::{plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};

use serde_json::{json, Map, Value};
use std::{collections::HashSet, path::Path};
use tauri::{AppHandle, Manager};

fn directory_key(path: &str) -> String {
    crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(path).trim_end_matches('/').to_owned()
}

pub(crate) fn normalize(paths: Vec<String>) -> Result<Vec<String>, String> {
    let mut seen = HashSet::new();
    let mut result = Vec::new();
    for path in paths {
        let raw = path.trim();
        if raw.is_empty() { continue; }
        let path = if raw.to_ascii_lowercase().starts_with("file:") {
            tauri::Url::parse(raw).map_err(|e| e.to_string())?.to_file_path().map_err(|_| "无效的目录地址")?.to_string_lossy().into_owned()
        } else { raw.to_owned() };
        if !Path::new(&path).is_absolute() || path.contains('\0') { return Err(format!("曲库目录必须是绝对路径：{path}")); }
        let mut clean = std::path::PathBuf::new();
        for part in Path::new(&path).components() {
            match part { std::path::Component::CurDir => {}, std::path::Component::ParentDir => { clean.pop(); }, other => clean.push(other.as_os_str()) }
        }
        let path = clean.to_string_lossy().into_owned();
        if seen.insert(directory_key(&path)) { result.push(path); }
    }
    Ok(result)
}

pub(crate) fn apply_settings(app: &AppHandle, values: &Map<String, Value>, settings: &mut Value) -> Result<(), String> {
    apply_directories(stored_directories(app)?,values,settings);
    Ok(())
}


fn apply_directories(stored:Option<Vec<String>>,_values:&Map<String,Value>,settings:&mut Value) {
    let dirs = stored.unwrap_or_default();
    settings["musicDir"] = json!(dirs.first().cloned().unwrap_or_default());
    settings["musicDirs"] = json!(dirs);
}
fn stored_directories(app:&AppHandle)->Result<Option<Vec<String>>,String>{
    library_domain::directories(&app.state::<Domains>(),&Control::new(Deadline::after(std::time::Duration::from_secs(5)))).map_err(|error|error.to_string())
}

pub(crate) fn read_paths(app:&AppHandle)->Result<Vec<String>,String> {
    let stored=stored_directories(app)?;
    Ok(stored.unwrap_or_default())
}

pub(crate) fn prepare(app:&AppHandle,paths:Vec<String>)->Result<PreparedDirectories,String> {
    if paths.len()>64 || paths.iter().any(|path|path.len()>32768){return Err("目录数量或路径长度超过限制".into());}
    let next=normalize(paths)?;
    let expected=stored_directories(app)?;
    let previous=expected.clone().unwrap_or_default();
    let old_keys=previous.iter().map(|path|directory_key(path)).collect::<HashSet<_>>();
    for path in &next {if !old_keys.contains(&directory_key(path)) && !crate::plugin_host::storage_files::local::is_dir(path){return Err(format!("目录不存在或不是文件夹：{path}"));}}
    Ok(PreparedDirectories{expected,previous,next})
}



fn remove_registered(expected: Option<Vec<String>>, paths: Vec<String>) -> crate::models::plugin_host::Result<PreparedDirectories> {
    use crate::models::plugin_host::{ErrorCode, HostError};
    let previous = expected.clone().unwrap_or_default();
    let targets = paths.iter().collect::<HashSet<_>>();
    if paths.is_empty() || paths.len() > 64 || targets.len() != paths.len() ||
        paths.iter().any(|path| path.trim().is_empty() || path.len() > 32768 || path.contains('\0')) {
        return Err(HostError::invalid("Expected unique imported music folders"));
    }
    if paths.iter().any(|path| !previous.contains(path)) {
        return Err(HostError::new(ErrorCode::NotFound, "The requested folder is not registered"));
    }
    let next = previous.iter().filter(|path| !targets.contains(path)).cloned().collect();
    Ok(PreparedDirectories { expected, previous, next })
}

pub(crate) fn prepare_remove(app: &AppHandle, paths: Vec<String>) -> crate::models::plugin_host::Result<PreparedDirectories> {
    use crate::models::plugin_host::{ErrorCode, HostError};
    remove_registered(stored_directories(app).map_err(|err| HostError::new(ErrorCode::ServiceUnavailable, err))?, paths)
}

/// This accepts only an already validated path from Mono's local picker.
pub(crate) fn prepare_picked(app: &AppHandle, path: &str) -> Result<Option<PreparedDirectories>, String> {
    let expected = stored_directories(app)?;
    let previous = expected.clone().unwrap_or_default();
    let key = directory_key(path);
    if previous.iter().any(|registered| directory_key(registered) == key) { return Ok(None); }
    if previous.len() >= 64 { return Err("Too many registered music folders".into()); }
    let mut next = previous.clone();
    next.push(path.to_owned());
    Ok(Some(PreparedDirectories { expected, previous, next }))
}

#[cfg(test)]
mod scoped_directory_tests {
    use super::remove_registered;
    #[test]
    fn only_exact_registered_roots_are_removed() {
        let existing = Some(vec!["/music".into(), "/keep".into()]);
        assert!(remove_registered(existing.clone(), vec!["/music".into(), "/not-registered".into()]).is_err());
        assert!(remove_registered(existing.clone(), vec!["/music/sub".into()]).is_err());
        assert!(remove_registered(existing.clone(), vec!["/music".into(), "/music".into()]).is_err());
        let change = remove_registered(existing.clone(), vec!["/music".into()]).unwrap();
        assert_eq!(change.expected, existing);
        assert_eq!(change.next, vec!["/keep".to_owned()]);
    }
}
