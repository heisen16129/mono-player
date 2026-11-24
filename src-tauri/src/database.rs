pub(crate) mod library_domain;
mod library_queries;
pub(crate) mod library_directories;
pub(crate) mod scanned_tracks;
pub(crate) mod playback_session;
pub(crate) mod playback_domain;
pub(crate) mod favorites;
pub(crate) mod collections_domain;
pub(crate) mod playlists;

pub(crate) mod library_statistics;
pub(crate) mod library_search;
pub(crate) mod search_history;
pub(crate) mod search_history_domain;

pub(crate) mod download_records;
pub(crate) mod downloads_domain;

use crate::api_response::ApiResponse;
use crate::models::{artist_names, Track};
use crate::{models::sqlite_domain::{TrackIdentity,TrackChange},plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};
use lofty::config::WriteOptions;
use lofty::file::{AudioFile, FileType, TaggedFileExt};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::prelude::Accessor;
use lofty::tag::{ItemKey, Tag};
use rodio::{Decoder, Source};
use rusqlite::Connection;

use serde::{Deserialize, Serialize};
use crate::plugin_host::storage_files::{local as fs, TaskFiles};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};

#[derive(Debug, Deserialize)]
pub(crate) struct UpdateTrackMetadataRequest {
    pub(crate) id: i64,
    pub(crate) path: String,
    pub(crate) title: String,
    pub(crate) artist: Option<String>,
    pub(crate) album: Option<String>,
    pub(crate) year: Option<u32>,
    pub(crate) genre: Option<String>,
    #[serde(rename = "trackNumber")]
    pub(crate) track_number: Option<u32>,
}

#[derive(Debug, Serialize)]
pub(crate) struct UpdateTrackMetadataResult {
    pub(crate) id: i64,
    pub(crate) title: String,
    pub(crate) artist: Vec<String>,
    pub(crate) album: Option<String>,
    pub(crate) year: Option<u32>,
    pub(crate) genre: Option<String>,
    #[serde(rename = "trackNumber")]
    pub(crate) track_number: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpdateTrackCoverRequest {
    #[serde(rename = "trackId")]
    pub(crate) track_id: i64,
    pub(crate) path: String,
    #[serde(rename = "coverPath")]
    pub(crate) cover_path: String,
    #[serde(rename = "embedMetadata", default = "default_true")]
    pub(crate) embed_metadata: bool,
}

#[derive(Debug, Serialize)]
pub(crate) struct UpdateTrackCoverResult {
    pub(crate) artwork: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
pub(crate) struct RefreshTrackDurationRequest {
    pub(crate) id: i64,
    pub(crate) path: String,
}

#[derive(Debug, Serialize)]
pub(crate) struct RefreshTrackDurationResult {
    pub(crate) id: i64,
    pub(crate) duration: u64,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ReadTrackAudioInfoRequest {
    pub(crate) path: String,
}

#[derive(Debug, Serialize)]
pub(crate) struct TrackAudioInfo {
    #[serde(rename = "durationSeconds")]
    pub(crate) duration_seconds: Option<u64>,
    #[serde(rename = "containerFormat")]
    pub(crate) container_format: Option<String>,
    pub(crate) codec: Option<String>,
    #[serde(rename = "bitrateKbps")]
    pub(crate) bitrate_kbps: Option<u32>,
    #[serde(rename = "sampleRateHz")]
    pub(crate) sample_rate_hz: Option<u32>,
    #[serde(rename = "bitDepth")]
    pub(crate) bit_depth: Option<u8>,
    pub(crate) lossless: Option<bool>,
    pub(crate) channels: Option<u8>,
    #[serde(rename = "fileSizeBytes")]
    pub(crate) file_size_bytes: Option<u64>,
}

pub(crate) fn update_track_metadata(
    engine: &Domains,
    request: UpdateTrackMetadataRequest,
) -> ApiResponse<UpdateTrackMetadataResult> {
    ApiResponse::from_result((|| {
        let title = normalize_required_text(request.title, "歌曲名称不能为空。")?;
        let artist = normalize_optional_text(request.artist);
        let album = normalize_optional_text(request.album);
        let genre = normalize_optional_text(request.genre);
        let year = request.year.filter(|value| (1000..=9999).contains(value));
        let track_number = request.track_number.filter(|value| *value > 0);
        std::panic::catch_unwind(AssertUnwindSafe(|| {
            write_track_file_metadata(
                &request.path,
                &title,
                artist.as_deref(),
                album.as_deref(),
                year,
                genre.as_deref(),
                track_number,
            )
        }))
        .map_err(|error| format!("音频标签写入器异常：{}", panic_message(error)))??;

        // The granted file mutation has completed; reconcile its actual metadata
        // even if the Remote caller stopped waiting in the meantime.
        let changed=library_domain::change_track(engine,TrackChange::Metadata{
            identity:TrackIdentity{id:request.id,path:request.path},title:title.clone(),artist:artist.clone(),album:album.clone(),
        },&Control::new(Deadline::after(std::time::Duration::from_secs(5)))).map_err(|error|error.to_string())?;

        if changed == 0 {
            return Err("没有找到要更新的歌曲。".to_string());
        }

        Ok(UpdateTrackMetadataResult {
            id: request.id,
            title,
            artist: artist.as_deref().map(artist_names).unwrap_or_default(),
            album,
            year,
            genre,
            track_number,
        })
    })())
}

pub(crate) fn update_track_cover(
    app: AppHandle,
    engine: State<'_, Domains>,
    player_state: State<'_, crate::player::PlayerState>,
    request: UpdateTrackCoverRequest,
) -> ApiResponse<UpdateTrackCoverResult> {
    ApiResponse::from_result((|| {
        let track_path = Path::new(&request.path);
        let cover_path = Path::new(&request.cover_path);
        let cache_root = player_state.cache_dir()?;
        let artwork = if request.embed_metadata {
            let cover_data = fs::read(cover_path).map_err(|err| err.to_string())?;
            crate::covers::refresh_cached_cover_files_from_data_in(
                &cache_root,
                track_path,
                &cover_data,
            )?
            .map(|files| files.thumbnail_url)
        } else {
            crate::covers::write_sidecar_cover_files(&cache_root, track_path, cover_path)?
                .map(|files| files.thumbnail_url)
        };
        let cover_version = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH).map_err(|error| error.to_string())?.as_millis() as u64;
        let artwork = artwork.map(|value| crate::covers::display::versioned(&value, cover_version));
        library_domain::change_track(&engine,TrackChange::Cover{path:request.path.clone(),artwork:artwork.clone()},
            &Control::new(Deadline::after(std::time::Duration::from_secs(5)))).map_err(|error|error.to_string())?;
        player_state.publish_track_cover_change(
            &app,
            request.track_id,
            &request.path,
            artwork.clone(),
            None,
        );
        if request.embed_metadata {
            let track_path = request.path.clone();
            let cover_path = request.cover_path.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let write_result = catch_unwind(AssertUnwindSafe(|| {
                    write_track_cover_metadata(&track_path, &cover_path)
                }));
                match write_result {
                    Ok(Ok(())) => {}
                    Ok(Err(error)) => {
                        eprintln!(
                            "[cover] background embed failed, fallback to sidecar image: path={track_path} error={error}"
                        );
                        let _ = crate::covers::write_sidecar_cover_files(
                            &cache_root,
                            Path::new(&track_path),
                            Path::new(&cover_path),
                        );
                    }
                    Err(error) => {
                        eprintln!(
                            "[cover] background embed skipped after panic, fallback to sidecar image: path={} panic={}",
                            track_path,
                            panic_message(error)
                        );
                        let _ = crate::covers::write_sidecar_cover_files(
                            &cache_root,
                            Path::new(&track_path),
                            Path::new(&cover_path),
                        );
                    }
                }
            });
        }
        Ok(UpdateTrackCoverResult { artwork })
    })())
}

pub(crate) fn refresh_track_duration(
    engine: &Domains,
    control: &Control,
    request: RefreshTrackDurationRequest,
) -> ApiResponse<RefreshTrackDurationResult> {
    ApiResponse::from_result(refresh_track_duration_inner(engine, control, request))
}

pub(crate) fn read_track_audio_info(
    request: ReadTrackAudioInfoRequest,
) -> ApiResponse<TrackAudioInfo> {
    ApiResponse::from_result(read_track_audio_info_inner(request))
}

fn read_track_audio_info_inner(
    request: ReadTrackAudioInfoRequest,
) -> Result<TrackAudioInfo, String> {
    let path = normalized_local_file_path(&request.path)?;
    let file_size_bytes = fs::metadata(&path).map(|metadata| metadata.len()).ok();
    let (container_format, codec, lossless) = audio_format_labels(FileType::from_path(&path));
    let Ok(tagged_file) = crate::metadata::read_tagged_file(&path, "audio-info") else {
        return Ok(TrackAudioInfo {
            duration_seconds: None,
            container_format,
            codec,
            bitrate_kbps: None,
            sample_rate_hz: None,
            bit_depth: None,
            lossless,
            channels: None,
            file_size_bytes,
        });
    };
    let properties = tagged_file.properties();
    let (container_format, codec, lossless) = audio_format_labels(Some(tagged_file.file_type()));

    Ok(TrackAudioInfo {
        duration_seconds: Some(properties.duration().as_secs()).filter(|value| *value > 0),
        container_format,
        codec,
        bitrate_kbps: properties.audio_bitrate().filter(|value| *value > 0),
        sample_rate_hz: properties.sample_rate().filter(|value| *value > 0),
        bit_depth: properties.bit_depth().filter(|value| *value > 0),
        lossless,
        channels: properties.channels().filter(|value| *value > 0),
        file_size_bytes,
    })
}

fn audio_format_labels(
    file_type: Option<FileType>,
) -> (Option<String>, Option<String>, Option<bool>) {
    match file_type {
        Some(FileType::Aac) => (
            Some("AAC".to_string()),
            Some("AAC".to_string()),
            Some(false),
        ),
        Some(FileType::Aiff) => (
            Some("AIFF".to_string()),
            Some("PCM".to_string()),
            Some(true),
        ),
        Some(FileType::Ape) => (
            Some("APE".to_string()),
            Some("Monkey's Audio".to_string()),
            Some(true),
        ),
        Some(FileType::Flac) => (
            Some("FLAC".to_string()),
            Some("FLAC".to_string()),
            Some(true),
        ),
        Some(FileType::Mpeg) => (
            Some("MP3".to_string()),
            Some("MPEG Audio".to_string()),
            Some(false),
        ),
        Some(FileType::Mp4) => (Some("MP4/M4A".to_string()), None, None),
        Some(FileType::Mpc) => (
            Some("MPC".to_string()),
            Some("Musepack".to_string()),
            Some(false),
        ),
        Some(FileType::Opus) => (
            Some("Opus".to_string()),
            Some("Opus".to_string()),
            Some(false),
        ),
        Some(FileType::Vorbis) => (
            Some("Ogg Vorbis".to_string()),
            Some("Vorbis".to_string()),
            Some(false),
        ),
        Some(FileType::Speex) => (
            Some("Speex".to_string()),
            Some("Speex".to_string()),
            Some(false),
        ),
        Some(FileType::Wav) => (Some("WAV".to_string()), Some("PCM".to_string()), Some(true)),
        Some(FileType::WavPack) => (
            Some("WavPack".to_string()),
            Some("WavPack".to_string()),
            Some(true),
        ),
        Some(FileType::Custom(name)) => (Some(name.to_string()), None, None),
        Some(_) | None => (None, None, None),
    }
}

fn refresh_track_duration_inner(
    engine: &Domains,
    control: &Control,
    request: RefreshTrackDurationRequest,
) -> Result<RefreshTrackDurationResult, String> {
    let path = PathBuf::from(request.path.trim());
    if !fs::is_file(&path) {
        return Err("歌曲文件不存在。".to_string());
    }

    let duration = read_track_duration_seconds(&path)?;
    if duration == 0 {
        return Err("没有读取到有效的歌曲时长。".to_string());
    }

    let changed=library_domain::change_track(engine,TrackChange::Duration{
        identity:TrackIdentity{id:request.id,path:path.to_string_lossy().into_owned()},duration,
    },control).map_err(|error|error.to_string())?;

    if changed == 0 {
        return Err("没有找到要更新的歌曲。".to_string());
    }

    Ok(RefreshTrackDurationResult {
        id: request.id,
        duration,
    })
}

pub(crate) fn read_track_duration_seconds(path: &Path) -> Result<u64, String> {
    let files = TaskFiles::read_scope(path.parent().ok_or("Invalid audio path")?.to_path_buf()).map_err(|err| err.to_string())?;
    let file = files.open(path).map_err(|err| err.to_string())?;
    let size = file.len().map_err(|err| err.to_string())?;
    let decoder = match catch_unwind(AssertUnwindSafe(|| Decoder::builder().with_byte_len(size).with_data(file).build())) {
        Ok(Ok(decoder)) => decoder,
        Ok(Err(error)) => {
            return Err(format!(
                "读取失败：音频文件格式异常或包含损坏帧，无法读取时长。{error}"
            ));
        }
        Err(_) => {
            eprintln!(
                "[metadata] duration decoder panic path={}",
                path.to_string_lossy()
            );
            return Err("读取失败：音频解析器异常。".to_string());
        }
    };

    match catch_unwind(AssertUnwindSafe(|| decoder.total_duration())) {
        Ok(duration) => duration,
        Err(_) => {
            eprintln!(
                "[metadata] duration read panic path={}",
                path.to_string_lossy()
            );
            None
        }
    }
    .map(|duration| duration.as_secs())
    .filter(|duration| *duration > 0)
    .ok_or_else(|| "没有读取到有效的歌曲时长。".to_string())
}

/**
* id INTEGER PRIMARY KEY AUTOINCREMENT閿涙艾鐣炬稊澶夊瘜闁?id閿涘瞼琚崹瀣╄礋閺佸瓨鏆熼敍灞肩瑬閼奉亜濮╅柅鎺戭杻閵?   path TEXT NOT NULL UNIQUE閿涙艾鐡ㄩ崒銊╃叾娑旀劖鏋冩禒鍓佹畱鐠侯垰绶為妴渚糘T NULL 鐞涖劎銇氭稉宥堝厴娑撹櫣鈹栭敍瀛禢IQUE 鐞涖劎銇氱捄顖氱窞韫囧懘銆忛崬顖欑閿涘牓妲诲銏ゅ櫢婢跺秴缍嶉崗銉ユ倱娑撯偓妫ｆ牗鐡曢敍澶堚偓?   title TEXT NOT NULL閿涙艾鐡ㄩ崒銊︾摃閺囧弶鐖ｆ０姗堢礉娑撳秷鍏樻稉铏光敄閵?   artist TEXT閿涙艾鐡ㄩ崒銊ㄥ閺堫垰顔嶉崥宥囆為敍灞藉帒鐠侀晲璐熺粚鐚寸礄NULL閿涘鈧?   album TEXT閿涙艾鐡ㄩ崒銊ょ瑩鏉堟垵鎮曠粔甯礉閸忎浇顔忔稉铏光敄閵?   duration INTEGER閿涙艾鐡ㄩ崒銊︾摃閺囧弶妞傞梹鍖＄礄缁夋帪绱氶敍灞藉帒鐠侀晲璐熺粚鎭掆偓?   updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP閿涙俺顔囪ぐ鏇熸付閸氬孩娲块弬鐗堟闂傝揪绱濇妯款吇娑撳搫缍嬮崜宥嗘闂傚瓨鍩戦妴?*/
pub(crate) fn init_database(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("PRAGMA foreign_keys = ON;")?;
    db.execute(
        "CREATE TABLE IF NOT EXISTS tracks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            path TEXT NOT NULL UNIQUE,  
            title TEXT NOT NULL,
            artist TEXT,
            album TEXT,
            duration INTEGER,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            scan_id TEXT,
            music_dir TEXT,
            is_missing INTEGER NOT NULL DEFAULT 0,
            artwork TEXT,
            last_played_at INTEGER
        )",
        [],
    )?; //閸掓稑缂?tracks 鐞??  ? 閺冭绱濈€瑰啰娈戦柅鏄忕帆缁涘鐜禍搴濅簰娑?match 鐞涖劏鎻蹇ョ窗
    db.prepare("SELECT id,path,title,artist,album,duration,updated_at,added_at,scan_id,music_dir,artwork,last_played_at FROM tracks LIMIT 0")?;
    db.execute_batch("CREATE INDEX IF NOT EXISTS tracks_last_played ON tracks(last_played_at DESC, id DESC);")?;
    library_directories::init_table(db)?;
    download_records::init_table(db)?;
    search_history::init_table(db)?;
    playback_session::init_table(db)?;
    favorites::init_table(db)?;
    playlists::init_tables(db)?;
    Ok(())
}

/**
 * 閸戣姤鏆熼幒銉︽暪娑撯偓娑擃亝鏆熼幑顔肩氨鏉╃偞甯寸€电钖?db閿涘苯鑻熸潻鏂挎礀娑撯偓娑擃亜瀵橀崥顐ｅ閺堝娲搁惄顔煎灙鐞涖劎娈?Vec<Track>閵? * 閸戣姤鏆熸＃鏍у帥閸掓稑缂撴稉鈧稉?SQL 閺屻儴顕楃拠顓炲綖閿涘瞼鏁ゆ禍搴濈矤 tracks 鐞涖劋鑵戠拠璇插絿閹碘偓閺堝鏆熼幑顔衡偓? * 閻掕泛鎮楅敍灞煎▏閻?query_map 閺傝纭堕幍褑顢戦弻銉嚄閿涘苯鑻熸担璺ㄦ暏 map_err 婢跺嫮鎮婇柨娆掝嚖閵? * query_map 閺傝纭舵潻鏂挎礀娑撯偓娑?Result<Rows, Error>閿涘苯鍙炬稉?Rows 閺勵垯绔存稉顏囧嚡娴狅絽娅掗敍宀€鏁ゆ禍搴ㄤ憾閸樺棙鐓＄拠銏㈢波閺嬫嚎鈧? * 闁秴宸?Rows閿涘苯鐨㈠В蹇庣鐞涘本妲х亸鍕礋 Track 缂佹挻鐎担鎿勭礉楠炴儼绻戦崶鐐扮娑擃亜瀵橀崥顐ｅ閺?Track
 */





fn normalized_music_dir(root: &Path) -> String {
    normalized_track_path(&root.to_string_lossy())
        .trim_end_matches('/')
        .to_string()
}

pub(crate) fn normalized_track_path(path: &str) -> String {
    path.replace('\\', "/")
        .trim_start_matches("//?/")
        .to_ascii_lowercase()
}

fn normalize_optional_text(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn normalize_required_text(value: String, message: &str) -> Result<String, String> {
    let value = value.trim().to_string();
    if value.is_empty() {
        Err(message.to_string())
    } else {
        Ok(value)
    }
}



fn write_track_file_metadata(
    path: &str,
    title: &str,
    artist: Option<&str>,
    album: Option<&str>,
    year: Option<u32>,
    genre: Option<&str>,
    track_number: Option<u32>,
) -> Result<(), String> {
    let trimmed_path = path.trim();
    if trimmed_path.is_empty()
        || trimmed_path.starts_with("plugin://")
        || trimmed_path.starts_with("http://")
        || trimmed_path.starts_with("https://")
    {
        return Ok(());
    }

    let path = PathBuf::from(trimmed_path);
    if !fs::is_file(&path) {
        return Err("歌曲文件不存在。".to_string());
    }

    fs::edit_file(&path, |staged| {
    let mut tagged_file = crate::metadata::read_tagged_file(staged, "write-track-metadata")?;
    if tagged_file.primary_tag_mut().is_none() {
        tagged_file.insert_tag(Tag::new(tagged_file.primary_tag_type()));
    }

    if let Some(tag) = tagged_file.primary_tag_mut() {
        tag.set_title(title.to_string());
        match artist {
            Some(artist) => tag.set_artist(artist.to_string()),
            None => tag.remove_key(&ItemKey::TrackArtist),
        }
        match album {
            Some(album) => tag.set_album(album.to_string()),
            None => tag.remove_key(&ItemKey::AlbumTitle),
        }
        if let Some(year) = year {
            tag.set_year(year);
        }
        if let Some(genre) = genre {
            tag.insert_text(ItemKey::Genre, genre.to_string());
        }
        if let Some(track_number) = track_number {
            tag.set_track(track_number);
        }
    }

    tagged_file
        .save_to_path(staged, WriteOptions::default())
        .map_err(|err| err.to_string())
    })
}

fn write_track_cover_metadata(path: &str, cover_path: &str) -> Result<(), String> {
    let track_path = normalized_local_file_path(path)?;
    let cover_path = PathBuf::from(cover_path.trim());
    if !fs::is_file(&cover_path) {
        return Err("封面图片不存在。".to_string());
    }

    let data = fs::read(&cover_path).map_err(|err| err.to_string())?;
    let mime_type = image_mime_type(&cover_path, &data)
        .ok_or_else(|| "请选择 jpg、png、gif、bmp 或 tiff 图片。".to_string())?;

    fs::edit_file(&track_path, |staged| {
    let mut tagged_file = crate::metadata::read_tagged_file(staged, "write-track-cover")?;
    if tagged_file.primary_tag_mut().is_none() {
        tagged_file.insert_tag(Tag::new(tagged_file.primary_tag_type()));
    }

    if let Some(tag) = tagged_file.primary_tag_mut() {
        tag.remove_picture_type(PictureType::CoverFront);
        tag.push_picture(Picture::new_unchecked(
            PictureType::CoverFront,
            Some(mime_type),
            None,
            data,
        ));
    }

    tagged_file
        .save_to_path(staged, WriteOptions::default())
        .map_err(|err| err.to_string())
    })
}

fn normalized_local_file_path(path: &str) -> Result<PathBuf, String> {
    let trimmed_path = path.trim();
    if trimmed_path.is_empty()
        || trimmed_path.starts_with("plugin://")
        || trimmed_path.starts_with("http://")
        || trimmed_path.starts_with("https://")
    {
        return Err("只能修改本地歌曲文件。".to_string());
    }

    let path = PathBuf::from(trimmed_path);
    if !fs::is_file(&path) {
        return Err("歌曲文件不存在。".to_string());
    }
    Ok(path)
}

fn panic_message(error: Box<dyn std::any::Any + Send>) -> String {
    if let Some(message) = error.downcast_ref::<&str>() {
        return (*message).to_string();
    }
    if let Some(message) = error.downcast_ref::<String>() {
        return message.clone();
    }
    "unknown panic".to_string()
}

fn image_mime_type(path: &Path, data: &[u8]) -> Option<MimeType> {
    match path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg" | "jpeg") => return Some(MimeType::Jpeg),
        Some("png") => return Some(MimeType::Png),
        Some("gif") => return Some(MimeType::Gif),
        Some("bmp") => return Some(MimeType::Bmp),
        Some("tif" | "tiff") => return Some(MimeType::Tiff),
        _ => {}
    }

    if data.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(MimeType::Jpeg)
    } else if data.starts_with(b"\x89PNG\r\n\x1A\n") {
        Some(MimeType::Png)
    } else if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
        Some(MimeType::Gif)
    } else if data.starts_with(b"BM") {
        Some(MimeType::Bmp)
    } else if data.starts_with(b"II*\0") || data.starts_with(b"MM\0*") {
        Some(MimeType::Tiff)
    } else {
        None
    }
}

fn track_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Track> {
    Ok(Track {
        id: row.get(0)?,
        path: row.get(1)?,
        title: row.get(2)?,
        artist: row.get(3)?,
        album: row.get(4)?,
        duration: row.get(5)?,
        added_at: row.get(6)?,
        scan_id: row.get(7)?,
        year: None,
        genre: None,
        track_number: None,
        artwork: row.get(8)?,
        last_played_at: row.get(9)?,
        associated_artwork: None,
        lyrics: None,
        associated_lyrics: None,
        source_id: None,
        source_name: None,
        source_provider_id: None,
        source_raw: None,
    })
}




