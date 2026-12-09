use super::{
    cover_extension, make_download_stem_from_parts, mime_type_from_bytes,
    mime_type_from_content_type, write_cover_to_track_metadata,
    write_track_sidecar_cover_file_url, DownloadCoverRequest, DownloadCoverResult,
};
use crate::{plugin_host::playback_remote::player::PlayerState,plugin_host::library_remote::repository::library_domain,models::sqlite_domain::{TrackIdentity,TrackChange},plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};
use lofty::picture::MimeType;
use crate::plugin_host::storage_files::local as fs;
use std::{
    io::Read,
    panic::{catch_unwind, AssertUnwindSafe},
    path::Path,
    time::Duration,
};
const MAX_BYTES: usize = 16 * 1024 * 1024;
pub(crate) struct Prepared {
    request: DownloadCoverRequest,
    data: Vec<u8>,
    mime_type: Option<MimeType>,
}

pub(crate) fn local_path(request: &DownloadCoverRequest) -> Option<&str> {
    request.track_path.as_deref().map(str::trim).filter(|path| {
        !path.is_empty()
            && !path.starts_with("https://")
            && !path.starts_with("http://")
            && !path.starts_with("plugin://")
    })
}
pub(crate) fn prepare(
    request: DownloadCoverRequest,
    timeout: Duration,
) -> Result<Prepared, String> {
    if !Path::new(request.download_dir.trim()).is_absolute()
        || request.download_dir.chars().any(char::is_control)
    {
        return Err("请选择有效的封面保存目录".into());
    }
    if request.title.len() > 4096
        || request
            .artist
            .as_ref()
            .is_some_and(|artist| artist.len() > 4096)
    {
        return Err("封面保存参数过大".into());
    }
    if let Some(path) = local_path(&request) {
        let path = Path::new(path);
        if !path.is_absolute()
            || !fs::symlink_metadata(path)
                .is_ok_and(|metadata| metadata.is_file() && !metadata.file_type().is_symlink())
        {
            return Err("歌曲文件不存在或路径无效".into());
        }
    }
    let (data, mime_type) =
        if let Some(data) = request.data.as_ref().filter(|data| !data.is_empty()) {
            if data.len() > MAX_BYTES {
                return Err("封面图片过大".into());
            }
            (
                data.clone(),
                request
                    .mime_type
                    .as_deref()
                    .and_then(mime_type_from_content_type)
                    .or_else(|| mime_type_from_bytes(data)),
            )
        } else {
            let url = request
                .artwork_url
                .as_deref()
                .map(str::trim)
                .filter(|url| url.starts_with("https://") || url.starts_with("http://"))
                .ok_or("当前封面无法直接下载")?;
            let client = reqwest::blocking::Client::builder()
                .timeout(timeout.min(Duration::from_secs(30)))
                .user_agent("Mono Player/0.1.0")
                .build()
                .map_err(|error| error.to_string())?;
            let response = client.get(url).send().map_err(|error| error.to_string())?;
            if !response.status().is_success() {
                return Err(format!("HTTP {}", response.status().as_u16()));
            }
            if response
                .content_length()
                .is_some_and(|length| length > MAX_BYTES as u64)
            {
                return Err("封面图片过大".into());
            }
            let mime_type = response
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|value| value.to_str().ok())
                .and_then(mime_type_from_content_type);
            let mut data = Vec::new();
            response
                .take(MAX_BYTES as u64 + 1)
                .read_to_end(&mut data)
                .map_err(|error| error.to_string())?;
            if data.len() > MAX_BYTES {
                return Err("封面图片过大".into());
            }
            let mime_type = mime_type.or_else(|| mime_type_from_bytes(&data));
            (data, mime_type)
        };
    if data.is_empty() {
        return Err("封面图片为空".into());
    }
    let format = image::guess_format(&data).map_err(|_| "封面图片格式无效")?;
    if format != image::ImageFormat::Gif {
        let mut reader = image::ImageReader::with_format(std::io::Cursor::new(&data), format);
        let mut limits = image::Limits::default();
        limits.max_alloc = Some(64 * 1024 * 1024);
        limits.max_image_width = Some(8192);
        limits.max_image_height = Some(8192);
        reader.limits(limits);
        reader.decode().map_err(|_| "封面图片损坏或超过解码限制")?;
    } else if local_path(&request).is_some() {
        return Err("当前格式不支持写入歌曲封面".into());
    }
    Ok(Prepared {
        request,
        data,
        mime_type,
    })
}

// One granted save includes file changes and reconciliation of their actual
// cover state. No lifecycle lock is held while performing this commit.
pub(crate) fn commit(
    engine: &Domains,
    player: &PlayerState,
    prepared: Prepared,
    files: Option<&crate::plugin_host::file_operations::ManagedDirectory>,
) -> Result<DownloadCoverResult, String> {
    let Prepared {
        request,
        data,
        mime_type,
    } = prepared;
    if let Some(track_path) = local_path(&request) {
        let embedded = catch_unwind(AssertUnwindSafe(|| {
            write_cover_to_track_metadata(Some(track_path), &data, mime_type.clone())
        }))
        .ok()
        .and_then(Result::ok)
        .unwrap_or(false);
        let sidecar = if embedded {
            false
        } else {
            write_track_sidecar_cover_file_url(Path::new(track_path), &data, mime_type.as_ref())?
                .is_some()
        };
        if embedded || sidecar {
            let cache = player.cache_dir()?;
            let artwork = if embedded {
                crate::plugin_host::artwork::covers::refresh_cached_cover_files_in(&cache, Path::new(track_path))?
            } else {
                crate::plugin_host::artwork::covers::refresh_cached_cover_files_from_data_in(
                    &cache,
                    Path::new(track_path),
                    &data,
                )?
            }
            .map(|files| files.thumbnail_url);
            if artwork.is_some() {
                library_domain::change_track(engine,TrackChange::CoverForTrack{identity:TrackIdentity{id:request.track_id,path:track_path.into()},artwork:artwork.clone()},
                    &Control::new(Deadline::after(Duration::from_secs(5)))).map_err(|error|error.to_string())?;
            }
            return Ok(DownloadCoverResult {
                path: None,
                embedded_in_track: embedded,
                artwork,
            });
        }
    }
    let directory = Path::new(request.download_dir.trim());
    let stem = make_download_stem_from_parts(request.artist.as_deref(), request.title.trim());
    let files=files.filter(|files|files.root()==directory).ok_or("Cover storage scope unavailable")?;
    let path=crate::plugin_host::storage_files::write_unique(files,&stem,cover_extension(mime_type.as_ref(),&data),&data).map_err(|error|error.to_string())?;
    Ok(DownloadCoverResult {
        path: Some(path.to_string_lossy().into_owned()),
        embedded_in_track: false,
        artwork: None,
    })
}


