use super::{covers, resolve, storage_files, unavailable};
use crate::models::plugin_host::Result;
use crate::models::sqlite_domain::{TrackChange, TrackIdentity};
use crate::plugin_host::library_remote::repository::library_domain;
use crate::plugin_host::{
    remote::native::CallContext,
    storage::{domain::Domains, sqlite::Control},
};
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::Manager;

pub(super) fn open(
    app: &tauri::AppHandle,
    params: &Value,
    context: &CallContext<'_>,
    cache: &Path,
    root: &Path,
    data_root: &Path,
    mut path: PathBuf,
) -> Result<(PathBuf, Option<Vec<u8>>)> {
    let original = params["original"] == true;
    if !original && storage_files::local::is_file(&path) {
        return Ok((path, None));
    }
    let fallback = |path: PathBuf| Ok((resolve::original(root, &path).unwrap_or(path), None));
    let Some(id) = params["trackId"].as_i64() else {
        return fallback(path);
    };
    let domains = app.state::<Domains>();
    let control = Control::from_remote(context);
    let Some((audio_path, artwork)) = library_domain::track_artwork_source(&domains, id, &control)?
    else {
        return fallback(path);
    };
    let audio = Path::new(&audio_path);
    let stored = artwork
        .as_deref()
        .and_then(|value| resolve::reference(root, data_root, value));
    let matches = stored.as_ref() == Some(&path);
    if !path.starts_with(root)
        || (!matches
            && path.file_stem().and_then(|stem| stem.to_str())
                != Some(covers::cover_cache_key(audio).as_str()))
    {
        return fallback(path);
    }
    context.check()?;
    if path.parent() == Some(root.join("cover-thumbnails").as_path())
        && !storage_files::local::is_file(&path)
    {
        let (replacement, bytes) = covers::recover(cache, audio, &path, original);
        if let Some(url) = replacement {
            context.check()?;
            let target = resolve::reference(root, data_root, &url).ok_or_else(unavailable)?;
            if let Some(previous) = artwork.filter(|old| matches && old != &url) {
                // A concurrent edit wins. A busy library must not hide a readable cover.
                let identity = TrackIdentity {
                    id,
                    path: audio_path,
                };
                let _ = library_domain::change_track(
                    &domains,
                    TrackChange::RepairThumbnail {
                        identity,
                        previous,
                        artwork: url,
                    },
                    &control,
                );
            }
            path = target;
        }
        if bytes.is_some() {
            return Ok((path, bytes));
        }
    } else {
        if original {
            if let Some(cover) = covers::read_cover_uncached(audio)
                .ok()
                .flatten()
                .filter(|cover| cover.data.len() <= 32 * 1024 * 1024)
            {
                return Ok((path, Some(cover.data)));
            }
        }
        if !storage_files::local::is_file(&path) {
            if let Some(cover) =
                covers::cached_cover_files_in(cache, audio).map_err(|_| unavailable())?
            {
                path = resolve::reference(root, data_root, &cover.thumbnail_url)
                    .ok_or_else(unavailable)?;
            }
        }
    }
    if original || !storage_files::local::is_file(&path) {
        return fallback(path);
    }
    Ok((path, None))
}
