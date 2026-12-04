pub(crate) mod lyrics;
pub(crate) mod cover;
pub(crate) mod provider_media;

use crate::models::{Track, TrackLyricVariant, TrackLyrics};
use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::prelude::Accessor;
use lofty::tag::{ItemKey, Tag};
use serde::{Deserialize, Serialize};
use crate::plugin_host::storage_files::local as file_storage;
use std::io::{Read, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::time::Duration;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DownloadTrackRequest {
    #[serde(rename = "taskId")]
    pub(crate) task_id: Option<String>,
    #[serde(rename = "downloadDir")]
    pub(crate) download_dir: String,
    pub(crate) track: Track,
    #[serde(rename = "preferredQuality")]
    pub(crate) preferred_quality: Option<String>,
    #[serde(rename = "qualityFallback")]
    pub(crate) quality_fallback: Option<String>,
    #[serde(rename = "lyricFormat")]
    pub(crate) lyric_format: Option<String>,
    #[serde(rename = "trackLyrics")]
    pub(crate) track_lyrics: Option<TrackLyrics>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub(crate) struct ResolvedDownloadTrackRequest {
    #[serde(rename = "taskId")]
    pub(crate) task_id: Option<String>,
    pub(crate) url: String,
    #[serde(default,rename="nativeMedia",skip_serializing_if="Option::is_none")]
    pub(crate) native_media:Option<provider_media::NativeMedia>,
    #[serde(rename = "downloadDir")]
    pub(crate) download_dir: String,
    pub(crate) title: String,
    pub(crate) artist: Option<String>,
    pub(crate) album: Option<String>,
    pub(crate) duration: Option<u64>,
    pub(crate) year: Option<u32>,
    pub(crate) genre: Option<String>,
    #[serde(rename = "trackNumber")]
    pub(crate) track_number: Option<u32>,
    pub(crate) lyrics: Option<String>,
    #[serde(rename = "lyricsFormat")]
    pub(crate) lyrics_format: Option<String>,
    pub(crate) artwork: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DownloadCoverRequest {
    #[serde(rename = "downloadDir")]
    pub(crate) download_dir: String,
    #[serde(rename = "trackId")]
    pub(crate) track_id: i64,
    #[serde(rename = "trackPath")]
    pub(crate) track_path: Option<String>,
    pub(crate) title: String,
    pub(crate) artist: Option<String>,
    #[serde(rename = "artworkUrl")]
    pub(crate) artwork_url: Option<String>,
    #[serde(rename = "mimeType")]
    pub(crate) mime_type: Option<String>,
    pub(crate) data: Option<Vec<u8>>,
}

#[derive(Clone)]
struct CoverArtwork {
    mime_type: MimeType,
    data: Vec<u8>,
}

#[derive(Debug, Deserialize, Serialize)]
pub(crate) struct DownloadTrackResult {
    pub(crate) warning: Option<String>,
    #[serde(rename = "filePath")]
    pub(crate) file_path: String,
    #[serde(rename = "lyricsPath")]
    pub(crate) lyrics_path: Option<String>,
}

#[derive(Debug, Serialize)]
pub(crate) struct DownloadCoverResult {
    pub(crate) path: Option<String>,
    #[serde(rename = "embeddedInTrack")]
    pub(crate) embedded_in_track: bool,
    #[serde(serialize_with = "crate::plugin_host::artwork::covers::display::serialize")]
    pub(crate) artwork: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DownloadQueueEvent {
    pub(crate) task_id: String,
    pub(crate) status: String,
    pub(crate) progress: u8,
    pub(crate) file_path: Option<String>,
    pub(crate) lyrics_path: Option<String>,
    pub(crate) error: Option<String>,
}

const AUDIO_DOWNLOAD_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";
const NETEASE_REFERER: &str = "https://music.163.com/";

pub(crate) fn resolve_download_track_request(
    _app: &tauri::AppHandle,
    request: DownloadTrackRequest,
) -> Result<ResolvedDownloadTrackRequest, String> {
    let mut track = request.track;
    let url = track.path.trim().to_string();
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("download url must start with http:// or https://".into());
    }
    if request.track_lyrics.is_some() {
        track.lyrics = request.track_lyrics.clone();
    }

    let lyric_variant = track_lyrics_variant(&track.lyrics, request.lyric_format.as_deref());
    let lyrics = lyric_variant
        .as_ref()
        .map(|variant| variant.content.clone());
    let lyrics_format = lyric_variant.map(|variant| variant.format);

    Ok(ResolvedDownloadTrackRequest {
        task_id: request.task_id,
        url,
        native_media:None,
        download_dir: request.download_dir,
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration: track.duration,
        year: track.year,
        genre: track.genre,
        track_number: track.track_number,
        lyrics,
        lyrics_format,
        artwork: track.artwork,
    })
}

pub(crate) fn track_lyrics_variant(
    lyrics: &Option<TrackLyrics>,
    preferred_format: Option<&str>,
) -> Option<TrackLyricVariant> {
    let lyrics = lyrics.as_ref()?;
    let preferred_format = preferred_format
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.to_ascii_lowercase());
    let default_format = lyrics.default_format.as_deref();
    lyrics
        .lyrics
        .iter()
        .find(|variant| {
            preferred_format
                .as_deref()
                .map(|format| variant.format.trim().eq_ignore_ascii_case(format))
                .unwrap_or(false)
        })
        .or_else(|| {
            lyrics
                .lyrics
                .iter()
                .find(|variant| Some(variant.format.as_str()) == default_format)
        })
        .or_else(|| lyrics.lyrics.first())
        .filter(|variant| !variant.content.trim().is_empty())
        .cloned()
}

pub(crate) fn download_online_track_blocking_with_progress<F: FnMut(u8) -> Result<(), String>>(
    request: ResolvedDownloadTrackRequest,
    mut report_progress: F,
) -> Result<DownloadTrackResult, String> {
    if request.native_media.is_some(){return provider_media::download(request,report_progress);}
    if !request.url.starts_with("https://") && !request.url.starts_with("http://") {
        return Err("download url must start with http:// or https://".to_string());
    }

    let download_dir = PathBuf::from(request.download_dir.trim());
    if download_dir.as_os_str().is_empty() {
        return Err("请先在设置中选择下载位置。".to_string());
    }
    let files = crate::plugin_host::storage_files::TaskFiles::new(download_dir.clone()).map_err(|err|err.to_string())?;

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(90))
        .user_agent(AUDIO_DOWNLOAD_USER_AGENT)
        .build()
        .map_err(|err| err.to_string())?;
    eprintln!("[download] audio request url={}", request.url);
    let response = client
        .get(&request.url)
        .header(reqwest::header::ACCEPT, "audio/*,*/*;q=0.8")
        .header(reqwest::header::REFERER, NETEASE_REFERER)
        .send()
        .map_err(|err| err.to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("HTTP {}", status.as_u16()));
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let extension = infer_audio_extension(&request.url, content_type.as_deref());
    let stem = make_download_stem(&request);
    let mut pending=files.begin().map_err(|error|error.to_string())?;
    write_response_to_file(response,&mut pending,&mut report_progress)?;
    let artwork=download_artwork(&client,request.artwork.as_deref());
    report_progress(94)?;
    let (pending,fallback)=write_audio_metadata_safely(&files,pending,&request,artwork);
    report_progress(96)?;
    let file_path=pending.finish(&stem,extension).map_err(|error|error.to_string())?;
    complete_download(&files,file_path,&request,fallback)
}

fn write_response_to_file<F>(
    mut response: reqwest::blocking::Response,
    file: &mut crate::plugin_host::storage_files::PendingFile,
    report_progress: &mut F,
) -> Result<(), String>
where
    F: FnMut(u8) -> Result<(), String>,
{
    let total_bytes = response.content_length();

    let mut buffer = [0_u8; 64 * 1024];
    let mut downloaded = 0_u64;

    loop {
        let bytes_read = response.read(&mut buffer).map_err(|err| err.to_string())?;
        if bytes_read == 0 {
            break;
        }

        file.write_all(&buffer[..bytes_read])
            .map_err(|err| err.to_string())?;
        downloaded += bytes_read as u64;

        if let Some(total_bytes) = total_bytes.filter(|value| *value > 0) {
            let progress = ((downloaded.saturating_mul(90) / total_bytes).min(90)) as u8;
            report_progress(progress)?;
        } else {
            report_progress(10)?;
        }
    }

    file.sync_all().map_err(|err| err.to_string())?;
    report_progress(92)?;
    Ok(())
}

fn write_audio_metadata_safely(files:&crate::plugin_host::storage_files::TaskFiles,pending:crate::plugin_host::storage_files::PendingFile,request:&ResolvedDownloadTrackRequest,artwork:Option<CoverArtwork>)->(crate::plugin_host::storage_files::PendingFile,Option<CoverArtwork>){
    let fallback=artwork.clone();
    let result=catch_unwind(AssertUnwindSafe(||{
        let mut edited=files.begin().map_err(|error|error.to_string())?;
        let mut source=files.open(pending.path()).map_err(|error|error.to_string())?;
        std::io::copy(&mut source,&mut edited).map_err(|error|error.to_string())?;
        edited.sync_all().map_err(|error|error.to_string())?;
        files.edit(edited.path(),|path|write_audio_metadata(path,request,artwork))?;
        Ok::<_,String>(edited)
    }));
    match result{
        Ok(Ok(edited))=>(edited,None),
        _=>{eprintln!("[download] metadata could not be written; preserving downloaded audio");(pending,fallback)}
    }
}fn complete_download(files:&crate::plugin_host::storage_files::TaskFiles,path:PathBuf,request:&ResolvedDownloadTrackRequest,fallback:Option<CoverArtwork>)->Result<DownloadTrackResult,String>{
    let stem=path.file_stem().and_then(|name|name.to_str()).ok_or("Invalid committed filename")?;
    let mut warnings=Vec::new();
    if let Some(artwork)=fallback{if files.save(stem,cover_extension(Some(&artwork.mime_type),&artwork.data),&artwork.data).is_err(){warnings.push("封面附件保存失败".to_string());}}
    let lyrics_path=match write_lyrics_file(files,stem,request.lyrics.as_deref(),request.lyrics_format.as_deref()){Ok(path)=>path,Err(_)=>{warnings.push("歌词附件保存失败".to_string());None}};
    Ok(DownloadTrackResult{file_path:path.to_string_lossy().into_owned(),lyrics_path:lyrics_path.map(|path|path.to_string_lossy().into_owned()),warning:if warnings.is_empty(){None}else{Some(warnings.join("；"))}})
}
fn write_audio_metadata(
    path: &Path,
    request: &ResolvedDownloadTrackRequest,
    artwork: Option<CoverArtwork>,
) -> Result<(), String> {
    let mut tagged_file = crate::plugin_host::track_info_remote::metadata::read_tagged_file(path, "download-write-metadata")?;

    if tagged_file.primary_tag_mut().is_none() {
        tagged_file.insert_tag(Tag::new(tagged_file.primary_tag_type()));
    }

    if let Some(tag) = tagged_file.primary_tag_mut() {
        tag.set_title(request.title.clone());
        if let Some(artist) = request
            .artist
            .as_ref()
            .filter(|value| !value.trim().is_empty())
        {
            tag.set_artist(artist.clone());
        }
        if let Some(album) = request
            .album
            .as_ref()
            .filter(|value| !value.trim().is_empty())
        {
            tag.set_album(album.clone());
        }
        if let Some(duration) = request.duration {
            tag.insert_text(ItemKey::Length, (duration * 1000).to_string());
        }
        if let Some(year) = request.year.filter(|value| (1000..=9999).contains(value)) {
            tag.set_year(year);
        }
        if let Some(genre) = request
            .genre
            .as_ref()
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
        {
            tag.insert_text(ItemKey::Genre, genre.to_string());
        }
        if let Some(track_number) = request.track_number.filter(|value| *value > 0) {
            tag.set_track(track_number);
        }
        if let Some(lyrics) = request
            .lyrics
            .as_ref()
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
        {
            tag.insert_text(ItemKey::Lyrics, lyrics.to_string());
        }
        if let Some(artwork) = artwork {
            tag.remove_picture_type(PictureType::CoverFront);
            tag.push_picture(Picture::new_unchecked(
                PictureType::CoverFront,
                Some(artwork.mime_type),
                None,
                artwork.data,
            ));
        }
    }

    tagged_file
        .save_to_path(path, WriteOptions::default())
        .map_err(|err| err.to_string())?;
    Ok(())
}

fn write_track_sidecar_cover_file_url(
    track_path: &Path,
    data: &[u8],
    mime_type: Option<&MimeType>,
) -> Result<Option<String>, String> {
    if !file_storage::is_file(track_path) {
        return Ok(None);
    }
    let Some(parent) = track_path.parent() else {
        return Ok(None);
    };
    let Some(stem) = track_path.file_stem().and_then(|value| value.to_str()) else {
        return Ok(None);
    };

    let extension = cover_extension(mime_type, data);
    let cover_path = parent.join(format!("{stem}.{extension}"));
    file_storage::write(&cover_path, data).map_err(|err| err.to_string())?;
    Ok(local_file_url(&cover_path))
}

#[cfg(target_os = "windows")]
fn local_file_url(path: &Path) -> Option<String> {
    Some(format!(
        "file:///{}",
        path.to_string_lossy().replace('\\', "/")
    ))
}

#[cfg(not(target_os = "windows"))]
fn local_file_url(path: &Path) -> Option<String> {
    tauri::Url::from_file_path(path)
        .ok()
        .map(|url| url.to_string())
}

fn write_cover_to_track_metadata(
    track_path: Option<&str>,
    data: &[u8],
    mime_type: Option<MimeType>,
) -> Result<bool, String> {
    let Some(track_path) = track_path.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(false);
    };
    if track_path.starts_with("http://")
        || track_path.starts_with("https://")
        || track_path.starts_with("plugin://")
    {
        return Ok(false);
    }

    let path = PathBuf::from(track_path);
    if !file_storage::is_file(&path) {
        return Ok(false);
    }

    file_storage::edit_file(&path,|path| {
    let mut tagged_file = crate::plugin_host::track_info_remote::metadata::read_tagged_file(path, "download-write-cover")?;
    if tagged_file.primary_tag_mut().is_none() {
        tagged_file.insert_tag(Tag::new(tagged_file.primary_tag_type()));
    }

    let mime_type = mime_type
        .or_else(|| mime_type_from_bytes(data))
        .unwrap_or(MimeType::Jpeg);
    if let Some(tag) = tagged_file.primary_tag_mut() {
        tag.remove_picture_type(PictureType::CoverFront);
        tag.push_picture(Picture::new_unchecked(
            PictureType::CoverFront,
            Some(mime_type),
            None,
            data.to_vec(),
        ));
    }

    tagged_file
        .save_to_path(&path, WriteOptions::default())
        .map_err(|err| err.to_string())?;
    Ok(true)
    })
}

fn download_artwork(
    client: &reqwest::blocking::Client,
    artwork_url: Option<&str>,
) -> Option<CoverArtwork> {
    let artwork_url = artwork_url?.trim();
    if let Some(image)=artwork_url.strip_prefix("data:"){
        use base64::{engine::general_purpose::STANDARD,Engine as _};
        let (header,body)=image.split_once(",")?;let mime=header.strip_suffix(";base64")?;
        let data=STANDARD.decode(body).ok()?;let mime_type=mime_type_from_bytes(&data).or_else(||mime_type_from_content_type(mime))?;
        return Some(CoverArtwork{mime_type,data});
    }

    if artwork_url.is_empty()
        || (!artwork_url.starts_with("https://") && !artwork_url.starts_with("http://"))
    {
        return None;
    }

    let response = client.get(artwork_url).send().ok()?;
    if !response.status().is_success() {
        return None;
    }

    let header_mime = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(mime_type_from_content_type);
    let data = response.bytes().ok()?.to_vec();
    let mime_type = header_mime.or_else(|| mime_type_from_bytes(&data))?;

    Some(CoverArtwork { mime_type, data })
}

fn mime_type_from_content_type(content_type: &str) -> Option<MimeType> {
    let mime_type = content_type.split(';').next()?.trim();
    match MimeType::from_str(mime_type) {
        MimeType::Unknown(_) => None,
        known => Some(known),
    }
}

fn mime_type_from_bytes(data: &[u8]) -> Option<MimeType> {
    match data {
        [0xFF, 0xD8, 0xFF, ..] => Some(MimeType::Jpeg),
        [0x89, b'P', b'N', b'G', ..] => Some(MimeType::Png),
        [b'G', b'I', b'F', ..] => Some(MimeType::Gif),
        [b'B', b'M', ..] => Some(MimeType::Bmp),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some(MimeType::from_str("image/webp")),
        _ => None,
    }
}

fn cover_extension(mime_type: Option<&MimeType>, data: &[u8]) -> &'static str {
    if data.len()>=12 && &data[..4]==b"RIFF" && &data[8..12]==b"WEBP"{return "webp";}
    let inferred_mime_type = mime_type.cloned().or_else(|| mime_type_from_bytes(data));
    match inferred_mime_type.as_ref() {
        Some(MimeType::Jpeg) => "jpg",
        Some(MimeType::Png) => "png",
        Some(MimeType::Gif) => "gif",
        Some(MimeType::Bmp) => "bmp",
        _ => "jpg",
    }
}

fn write_lyrics_file(
    files: &crate::plugin_host::storage_files::TaskFiles,
    stem: &str,
    lyrics: Option<&str>,
    format: Option<&str>,
) -> Result<Option<PathBuf>, String> {
    let Some(lyrics) = lyrics.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };

    let extension = normalize_lyrics_extension(format).unwrap_or("lrc");
    let lyrics_path = files.save(stem,extension,lyrics.as_bytes()).map_err(|error|error.to_string())?;
    Ok(Some(lyrics_path))
}

fn normalize_lyrics_extension(format: Option<&str>) -> Option<&'static str> {
    match format.unwrap_or("lrc").trim().to_ascii_lowercase().as_str() {
        "" | "lrc" => Some("lrc"),
        "txt" => Some("txt"),
        "trans" => Some("trans"),
        "yrc" => Some("yrc"),
        "qrc" => Some("qrc"),
        "krc" => Some("krc"),
        "a2" => Some("a2"),
        _ => None,
    }
}

fn make_download_stem(request: &ResolvedDownloadTrackRequest) -> String {
    make_download_stem_from_parts(request.artist.as_deref(), request.title.trim())
}

fn make_download_stem_from_parts(artist: Option<&str>, title: &str) -> String {
    let artist = artist.map(|value| crate::models::artist_names(value).join(" & "));
    let mut parts = Vec::new();
    parts.push(title.trim());
    if let Some(artist) = artist.as_deref().filter(|value| !value.trim().is_empty()) {
        parts.push(artist.trim());
    }
    sanitize_file_name(&parts.join(" - "))
}

fn sanitize_file_name(value: &str) -> String {
    let cleaned = value
        .chars()
        .map(|character| match character {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            character if character.is_control() => '_',
            character => character,
        })
        .collect::<String>()
        .trim()
        .trim_matches('.')
        .to_string();

    if cleaned.is_empty() {
        "Unknown Track".to_string()
    } else {
        limit_file_name_chars(&cleaned, 80)
    }
}

fn limit_file_name_chars(value: &str, max_chars: usize) -> String {
    value.chars().take(max_chars).collect()
}

fn infer_audio_extension(url: &str, content_type: Option<&str>) -> &'static str {
    if let Some(extension) = extension_from_content_type(content_type) {
        return extension;
    }

    let path = url.split('?').next().unwrap_or(url);
    match Path::new(path)
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .as_deref()
    {
        Some("flac") => "flac",
        Some("m4a") | Some("mp4") => "m4a",
        Some("aac") => "aac",
        Some("ogg") => "ogg",
        Some("opus") => "opus",
        Some("wav") => "wav",
        _ => "mp3",
    }
}

fn extension_from_content_type(content_type: Option<&str>) -> Option<&'static str> {
    let content_type = content_type?.to_ascii_lowercase();
    if content_type.contains("flac") {
        Some("flac")
    } else if content_type.contains("mp4") || content_type.contains("m4a") {
        Some("m4a")
    } else if content_type.contains("aac") {
        Some("aac")
    } else if content_type.contains("ogg") {
        Some("ogg")
    } else if content_type.contains("opus") {
        Some("opus")
    } else if content_type.contains("wav") {
        Some("wav")
    } else if content_type.contains("mpeg") || content_type.contains("mp3") {
        Some("mp3")
    } else {
        None
    }
}

#[cfg(test)]
mod download_file_names {
    use super::make_download_stem_from_parts;

    #[test]
    fn multiple_artists_have_spaces_around_ampersands() {
        for artist in ["歌手甲&歌手乙", "歌手甲 &歌手乙", "歌手甲& 歌手乙", " 歌手甲  &  歌手乙 "] {
            assert_eq!(make_download_stem_from_parts(Some(artist), "歌曲"), "歌曲 - 歌手甲 & 歌手乙");
        }
        assert_eq!(make_download_stem_from_parts(Some("甲&乙&丙"), "歌曲"), "歌曲 - 甲 & 乙 & 丙");
    }

    #[test]
    fn ampersands_in_song_titles_keep_the_original_text() {
        assert_eq!(make_download_stem_from_parts(Some("歌手甲&歌手乙"), "猴子说 (M&K Remix)"),
            "猴子说 (M&K Remix) - 歌手甲 & 歌手乙");
    }

    #[test]
    fn single_or_missing_artists_keep_the_existing_naming() {
        assert_eq!(make_download_stem_from_parts(Some("周杰伦"), "七里香"), "七里香 - 周杰伦");
        assert_eq!(make_download_stem_from_parts(None, "七里香"), "七里香");
        assert_eq!(make_download_stem_from_parts(Some("  "), "七里香"), "七里香");
    }
}
