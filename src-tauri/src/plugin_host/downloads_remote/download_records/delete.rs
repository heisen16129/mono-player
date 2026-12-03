



use std::path::{Path, PathBuf};

pub(crate) use crate::plugin_host::downloads_remote::models::download_record::DownloadDeleteTarget as Target;


pub(crate) fn paths(target: &Target) -> Result<Vec<PathBuf>, String> {
    let root = target
        .item
        .download_request
        .as_ref()
        .map(|request| Path::new(&request.download_dir))
        .ok_or("缺少下载目录信息，请只清除记录")?;
    if !root.is_absolute() {
        return Err("下载目录无效".into());
    }
    let root = crate::plugin_host::storage_files::local::canonicalize(root).map_err(|error|error.to_string())?;
    let mut paths = Vec::new();
    for stored in [&target.item.file_path, &target.item.lyrics_path]
        .into_iter()
        .flatten()
    {
        let path = Path::new(stored);
        if !path.is_absolute() {
            return Err("下载文件路径无效".into());
        }
        let parent = crate::plugin_host::storage_files::local::canonicalize(
            path.parent().ok_or("下载文件路径无效")?,
        )
            .map_err(|error| error.to_string())?;
        if !parent.starts_with(&root) {
            return Err("下载文件超出原下载目录".into());
        }
        let path = parent.join(path.file_name().ok_or("下载文件路径无效")?);
        match crate::plugin_host::storage_files::local::metadata(&path) {
            Ok(metadata) if metadata.is_file() && !metadata.file_type().is_symlink() => {}
            Ok(_) => return Err("下载文件不能是目录或符号链接".into()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
        if !paths.contains(&path) {
            paths.push(path);
        }
    }
    Ok(paths)
}
pub(crate) fn remove_file(path: &Path) -> Result<(), String> {
    match crate::plugin_host::storage_files::local::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}
pub(crate) enum DeleteFailure<E> {
    Authorization(E),
    Filesystem,
}
pub(crate) fn remove_checked<E>(
    paths: &[PathBuf],
    mut grant: impl FnMut() -> Result<(), E>,
) -> Result<(), DeleteFailure<E>> {
    for path in paths {
        grant().map_err(DeleteFailure::Authorization)?;
        remove_file(path).map_err(|_| DeleteFailure::Filesystem)?;
    }
    Ok(())
}


