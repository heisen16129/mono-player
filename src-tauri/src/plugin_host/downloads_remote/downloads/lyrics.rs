use std::path::PathBuf;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Request {
    download_dir: String,
    title: String,
    artist: Option<String>,
    lyrics: String,
    format: String,
}
pub(crate) struct Prepared {
    pub(crate) directory: PathBuf,
    path: PathBuf,
    lyrics: String,
}
pub(crate) use crate::plugin_host::storage_files::WriteFailure as SaveFailure;
pub(crate) fn prepare(request: Request) -> Result<Prepared, String> {
    let directory = PathBuf::from(request.download_dir.trim());
    if !directory.is_absolute() || request.download_dir.chars().any(char::is_control) {
        return Err("请选择有效的歌词保存目录".into());
    }
    if request.title.len() > 4096
        || request
            .artist
            .as_ref()
            .is_some_and(|artist| artist.len() > 4096)
        || request.lyrics.len() > 2 * 1024 * 1024
    {
        return Err("歌词保存参数过大".into());
    }
    let lyrics = request.lyrics.trim().to_string();
    if lyrics.is_empty() {
        return Err("当前歌曲没有可下载的歌词".into());
    }
    let extension =
        super::normalize_lyrics_extension(Some(&request.format)).ok_or("不支持的歌词格式")?;
    let stem =
        super::make_download_stem_from_parts(request.artist.as_deref(), request.title.trim());
    let path = directory.join(format!("{stem}.{extension}"));
    Ok(Prepared {
        directory,
        path,
        lyrics,
    })
}
pub(crate) fn save<E>(
    prepared: &Prepared,
    files: &crate::plugin_host::file_operations::ManagedDirectory,
    grant: impl FnMut() -> Result<(), E>,
) -> Result<String, SaveFailure<E>> {
    crate::plugin_host::storage_files::write_named(files,&prepared.path,prepared.lyrics.as_bytes(),grant)?;
    Ok(prepared.path.to_string_lossy().into_owned())
}

