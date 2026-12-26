use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Options { kind: String, multiple: bool, title: Option<String>, #[serde(default)] filters: Vec<Filter> }
#[derive(Deserialize, Serialize)]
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
pub(super) fn select(app: &crate::context::HostContext, options: Options, done: impl FnOnce(Result<Option<Vec<String>>>) + Send + 'static) {
    let app=app.clone();
    crate::runtime::spawn_blocking(move || {
        let result=app.platform_call("file.select",serde_json::to_value(options).unwrap_or_default())
            .and_then(|value|serde_json::from_value::<Option<Vec<String>>>(value).map_err(|_|HostError::invalid("Invalid file selection result")))
            .and_then(|value| {
                if value.as_ref().is_some_and(|paths| paths.len()>512 || paths.iter().any(|path|path.len()>32768 || !std::path::Path::new(path).is_absolute())) { return Err(HostError::invalid("Invalid selected paths")); }
                Ok(value)
            });
        done(result);
    });
}
