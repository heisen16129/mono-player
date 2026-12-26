use serde_json::Value;
use std::path::PathBuf;

pub(super) fn theme(themes:&Value,id:&str,slot:&str)->Option<PathBuf>{
    if !id.starts_with("custom:") || !matches!(slot,"preview"|"background"){return None;}
    let theme=themes.as_array()?.iter().find(|theme|theme["id"]==id)?;
    let path=PathBuf::from(theme[slot].as_str()?);path.is_absolute().then_some(path)
}

/// Only host-saved background roles can select a path. RPC input contains no path.
pub(super) fn configured(settings:&Value,slot:&str)->Option<PathBuf>{
    configured_background(&settings["lyricsBackground"],slot)
}

pub(super) fn profile(app:&crate::context::HostContext,style:&str,background:&str,slot:&str)->Option<PathBuf>{
    let key=super::super::storage::application::records::appearance_key(style)?;
    let profile=crate::plugin_host::storage::application::store::read_value(app,&key).ok()??;
    configured_background(profile.get("mediaByBackground")?.get(background)?,slot)
}

fn configured_background(background:&Value,slot:&str)->Option<PathBuf>{
    let path=match slot{
        "media"=>background["mediaPath"].as_str(),
        "wallpaperMedia"=>background["wallpaperMediaPath"].as_str().filter(|path|!path.is_empty()).or_else(||background["wallpaperPreviewPath"].as_str()),
        "wallpaperPreview"=>background["wallpaperPreviewPath"].as_str().filter(|path|!path.is_empty()).or_else(||{
            (background["wallpaperProjectType"]=="image").then(||background["wallpaperMediaPath"].as_str()).flatten()
        }),
        _=>None,
    }?;
    let path=PathBuf::from(path);path.is_absolute().then_some(path)
}


