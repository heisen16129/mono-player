
pub(crate) use crate::plugin_host::downloads_remote::models::download_record::DownloadRevealTarget as RevealTarget;



// Filesystem work happens before acquiring lifecycle authority.
pub(crate) fn resolve(target: &mut RevealTarget) -> Result<(), String> {
    if !target.path.is_absolute() {return Err("下载文件路径无效".into());}
    target.path = crate::plugin_host::storage_files::local::canonicalize(&target.path).map_err(|_| "下载文件不存在")?;
    if !crate::plugin_host::storage_files::local::is_file(&target.path) {return Err("下载文件不存在".into());}
    Ok(())
}




