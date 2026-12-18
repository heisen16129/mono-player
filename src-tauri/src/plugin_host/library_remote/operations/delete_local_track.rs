use crate::models::{plugin_host::{ErrorCode, HostError, Request, Result}, Track};
use crate::plugin_host::{
    artwork::covers::SIDECAR_EXTENSIONS,
    commands::HostState,
    gateway::library_permissions,
    library_remote::{repository::{library_domain::{self, delete_track, List}, track_mapping::normalized_track_path}, scanner::{batch::ScanBatchState, is_audio_file}},
    local_lyrics_remote::lyrics::find_lyric_files,
    remote::native::CallContext,
    requests::{authorized_all, Deadline},
    storage::{domain::Domains, sqlite::Control},
    storage_files::{local as fs, TaskFiles},
};
use serde_json::Value;
use std::{collections::HashSet, io, path::{Path, PathBuf}, time::Duration};
use tauri::Manager;

fn unavailable(message: impl Into<String>) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, message.into())
}

fn key(path: &Path) -> String { normalized_track_path(&path.to_string_lossy()) }

fn same_folder(path: &Path, folder: &Path) -> bool {
    path.parent().is_some_and(|parent| key(parent) == key(folder))
}

fn lyrics(scope: &TaskFiles, folder: &Path, track: &Track) -> Vec<PathBuf> {
    let Some(stem) = Path::new(&track.path).file_stem().and_then(|stem| stem.to_str()) else {
        return Vec::new();
    };
    find_lyric_files(scope, folder, stem, Some(&track.title), track.artist.as_deref())
        .into_iter().map(|(_, path)| path).collect()
}

fn safe_file(path: &Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(info) => {
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if info.file_attributes() & 0x400 != 0 {
                    return Err(HostError::invalid("不能删除重解析点"));
                }
            }
            if !info.is_file() || info.file_type().is_symlink() {
                return Err(HostError::invalid("只能删除普通文件"));
            }
            Ok(true)
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(unavailable(format!("无法检查文件：{error}"))),
    }
}

fn sidecars(track: &Track, audio: &Path, folder: &Path, other_tracks: &[Track]) -> Result<Vec<PathBuf>> {
    let scope = TaskFiles::read_scope(folder.to_path_buf())
        .map_err(|error| unavailable(format!("无法读取歌曲所在目录：{error}")))?;
    let audio_key = key(audio);
    let others = other_tracks.iter().filter(|other| {
        other.id != track.id && same_folder(Path::new(&other.path), folder)
    }).collect::<Vec<_>>();
    let mut shared = others.iter().flat_map(|other| lyrics(&scope, folder, other))
        .map(|file| key(&file)).collect::<HashSet<_>>();
    let local_audio = scope.list_files().map_err(|error| unavailable(format!("无法检查共享文件：{error}")))?;
    let stem_shared = local_audio.iter().any(|file| {
        is_audio_file(file) && key(file) != audio_key &&
            key(&file.with_extension("")) == key(&audio.with_extension(""))
    }) || others.iter().any(|other| key(&Path::new(&other.path).with_extension("")) == key(&audio.with_extension("")));

    let mut files = lyrics(&scope, folder, track);
    let known_audio = others.iter().map(|other| key(Path::new(&other.path))).collect::<HashSet<_>>();
    if local_audio.iter().any(|file| is_audio_file(file) && key(file) != audio_key && !known_audio.contains(&key(file))) {
        // The tags of unindexed audio are unknown, so its metadata-based lyric matches cannot be excluded.
        shared.extend(files.iter().map(|file| key(file)));
    }
    if !stem_shared && !audio.file_stem().and_then(|name| name.to_str()).is_some_and(|name|
        ["cover", "folder", "front", "album"].iter().any(|common| name.eq_ignore_ascii_case(common))
    ) {
        files.extend(SIDECAR_EXTENSIONS.map(|extension| audio.with_extension(extension)));
    }
    if stem_shared {
        return Ok(Vec::new());
    }
    let mut candidates = Vec::new();
    for path in files {
        if !shared.contains(&key(&path)) && safe_file(&path)? {
            candidates.push(path);
        }
    }
    Ok(candidates)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Input { track_id: i64 }

pub(crate) fn dispatch(app: &tauri::AppHandle, request: &Request, context: &CallContext<'_>) -> Result<Value> {
    let input: Input = serde_json::from_value(request.params.clone())
        .map_err(|_| HostError::invalid("无效的曲目 ID"))?;
    let host = app.state::<HostState>();
    let permissions = library_permissions(&request.method).ok_or_else(|| HostError::invalid("未知的曲库操作"))?;
    let check = || authorized_all(&host.lifecycle, &context.access.consumer_binding, permissions, || context.check());
    check()?;
    let scans = app.state::<ScanBatchState>();
    let idle = scans.idle().map_err(|error| HostError::new(ErrorCode::Conflict, error))?;
    let engine = app.state::<Domains>();
    let control = Control::from_remote(context);
    let tracks = library_domain::read(&engine, List::All, &control)?;
    let track = tracks.iter().find(|track| track.id == input.track_id)
        .ok_or_else(|| HostError::new(ErrorCode::NotFound, "本地歌曲记录不存在"))?;
    let stored = Path::new(&track.path);
    if !stored.is_absolute() || !is_audio_file(stored) {
        return Err(HostError::invalid("只能删除曲库中的本地音频文件"));
    }
    let parent = stored.parent().ok_or_else(|| HostError::invalid("无效的音频目录"))?;
    let canonical = fs::canonicalize(parent).map_err(|error| unavailable(format!("无法定位音频目录：{error}")))?;
    let audio = canonical.join(stored.file_name().ok_or_else(|| HostError::invalid("无效的音频路径"))?);
    if !same_folder(&audio, parent) {
        return Err(HostError::invalid("不能通过链接目录删除歌曲"));
    }
    let exists = safe_file(&audio)?;
    let mut files = sidecars(track, &audio, &canonical, &tracks)?;
    if exists { files.push(audio); }
    for file in files {
        check()?;
        if safe_file(&file)? {
            fs::remove_file(&file).map_err(|error| unavailable(format!("删除失败，曲库记录已保留：{error}")))?;
        }
    }
    // Finish the database commit even if the page closes after the files have been removed.
    let finish = Control::new(Deadline::after(Duration::from_secs(15)));
    delete_track::commit(&engine, track.clone(), &finish)
        .map_err(|error| unavailable(format!("文件已删除，曲库记录清理失败：{}", error.message)))?;
    drop(idle);
    let queue = crate::plugin_host::playback_remote::player::remove_library_queue_sources(app, vec![track.path.clone()]);
    for event in ["changed", "favoritesChanged", "playlistsChanged", "recentChanged"] {
        let _ = crate::plugin_host::service_events::emit_library(app, event);
    }
    queue.map_err(|error| unavailable(format!("文件及曲库记录已删除，播放队列更新失败：{error}")))?;
    Ok(Value::Null)
}
