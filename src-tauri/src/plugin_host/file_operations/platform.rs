use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use tauri_plugin_dialog::DialogExt;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Options { kind: String, multiple: bool, title: Option<String>, #[serde(default)] filters: Vec<Filter> }
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Filter { name: String, extensions: Vec<String> }
pub(super) fn options(value: &Value) -> Result<Options> {
    let options: Options = serde_json::from_value(value.clone()).map_err(|_| HostError::invalid("Invalid file selection options"))?;
    if !matches!(options.kind.as_str(), "files" | "folders") || options.title.as_ref().is_some_and(|title| title.contains('\0') || title.chars().count() > 120)
        || options.filters.len() > 8 || (options.kind == "folders" && !options.filters.is_empty()) || options.filters.iter().any(|filter| filter.name.is_empty() || filter.name.chars().count() > 80 || filter.name.contains('\0') || filter.extensions.is_empty() || filter.extensions.len() > 32 || filter.extensions.iter().any(|extension| extension.is_empty() || extension.len() > 16 || !(extension == "*" || (extension.as_bytes()[0].is_ascii_alphanumeric() && extension.as_bytes()[extension.len()-1].is_ascii_alphanumeric() && extension.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_'))))) {
        return Err(HostError::invalid("Invalid file selection options"));
    }
    Ok(options)
}
pub(super) fn directory(params: &Value) -> Result<PathBuf> {
    let path = params["path"].as_str().ok_or_else(|| HostError::invalid("Missing directory"))?;
    if path.is_empty() || path.len() > 32768 || path.contains('\0') || !std::path::Path::new(path).is_absolute() { return Err(HostError::invalid("Expected an absolute local directory")); }
    let path = PathBuf::from(path);
    if !path.is_dir() { return Err(HostError::new(ErrorCode::NotFound, "Directory does not exist")); }
    Ok(path)
}
pub(super) fn open_directory(path: &std::path::Path) -> Result<()> {
    #[cfg(target_os = "windows")] let mut command = std::process::Command::new("explorer.exe");
    #[cfg(target_os = "macos")] let mut command = std::process::Command::new("open");
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))] let mut command = std::process::Command::new("xdg-open");
    command.arg(path).spawn().map(|_| ()).map_err(|_| HostError::new(ErrorCode::Internal, "Cannot open directory"))
}
pub(super) fn select(app: &tauri::AppHandle, options: Options, done: impl FnOnce(Result<Option<Vec<String>>>) + Send + 'static) {
    let mut dialog = app.dialog().file();
    if let Some(title) = options.title { dialog = dialog.set_title(title); }
    for filter in options.filters { dialog = dialog.add_filter(filter.name, &filter.extensions.iter().map(String::as_str).collect::<Vec<_>>()); }
    let callback = move |values: Option<Vec<tauri_plugin_dialog::FilePath>>| {
        let result = values.map(|values| {
            if values.len() > 512 { return Err(HostError::invalid("Too many selected files")); }
            values.into_iter().map(|value| {
                let path = value.into_path().map_err(|_| HostError::invalid("Expected a local selected path"))?;
                let path = path.to_str().filter(|path| path.len() <= 32768).ok_or_else(|| HostError::invalid("Selected path is unsupported"))?;
                Ok(path.to_string())
            }).collect::<Result<Vec<_>>>()
        }).transpose();
        done(result);
    };
    match (options.kind.as_str(), options.multiple) {
        ("files", true) => dialog.pick_files(callback),
        ("folders", true) => dialog.pick_folders(callback),
        ("folders", false) => dialog.pick_folder(move |value| callback(value.map(|value| vec![value]))),
        _ => dialog.pick_file(move |value| callback(value.map(|value| vec![value]))),
    }
}

pub(super) fn reveal_file(path: &std::path::Path) -> std::result::Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg("/select,")
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let Some(parent) = path.parent() else {
            return Err("无法打开歌曲所在文件夹。".to_string());
        };

        std::process::Command::new("xdg-open")
            .arg(parent)
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    }
}

