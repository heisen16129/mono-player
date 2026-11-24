use crate::{database::{self,library_domain},models::library_directories::PreparedDirectories,plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};

use serde_json::{json, Map, Value};
use std::{collections::HashSet, path::Path};
use tauri::{AppHandle, Manager};

fn directory_key(path: &str) -> String {
    database::normalized_track_path(path).trim_end_matches('/').to_owned()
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

fn legacy(settings: &Value) -> Vec<String> {
    let value = crate::settings::normalize(settings.clone());
    value["musicDirs"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect()
}

pub(crate) fn apply_settings(app: &AppHandle, values: &Map<String, Value>, settings: &mut Value) -> Result<(), String> {
    apply_directories(stored_directories(app)?,values,settings);
    Ok(())
}


fn apply_directories(stored:Option<Vec<String>>,values:&Map<String,Value>,settings:&mut Value) {
    let dirs = stored.unwrap_or_else(|| legacy(values.get(crate::settings::KEY).unwrap_or(&Value::Null)));
    settings["musicDir"] = json!(dirs.first().cloned().unwrap_or_default());
    settings["musicDirs"] = json!(dirs);
}
fn stored_directories(app:&AppHandle)->Result<Option<Vec<String>>,String>{
    library_domain::directories(&app.state::<Domains>(),&Control::new(Deadline::after(std::time::Duration::from_secs(5)))).map_err(|error|error.to_string())
}

pub(crate) fn read_paths(app:&AppHandle)->Result<Vec<String>,String> {
    let stored=stored_directories(app)?;
    match stored{Some(paths)=>Ok(paths),None=>Ok(legacy(crate::store::read_values(app)?.get(crate::settings::KEY).unwrap_or(&Value::Null)))}
}

pub(crate) fn prepare(app:&AppHandle,paths:Vec<String>)->Result<PreparedDirectories,String> {
    if paths.len()>64 || paths.iter().any(|path|path.len()>32768){return Err("目录数量或路径长度超过限制".into());}
    let next=normalize(paths)?;
    let expected=stored_directories(app)?;
    let previous=match &expected{Some(paths)=>paths.clone(),None=>legacy(crate::store::read_values(app)?.get(crate::settings::KEY).unwrap_or(&Value::Null))};
    let old_keys=previous.iter().map(|path|directory_key(path)).collect::<HashSet<_>>();
    for path in &next {if !old_keys.contains(&directory_key(path)) && !crate::plugin_host::storage_files::local::is_dir(path){return Err(format!("目录不存在或不是文件夹：{path}"));}}
    Ok(PreparedDirectories{expected,previous,next})
}


