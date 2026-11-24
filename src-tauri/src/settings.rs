use serde_json::{Value, json};

pub(crate) const KEY: &str = "mono-player-settings";

fn color(value: &Value) -> bool {
    value.as_str().is_some_and(|s| s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|c| c.is_ascii_hexdigit()))
}

fn number(object: &mut Value, key: &str, min: f64, max: f64, fallback: &Value, round: bool) {
    let value = object[key].as_f64().or_else(|| object[key].as_str().and_then(|s| s.parse::<f64>().ok()));
    let value = value.filter(|v| v.is_finite()).unwrap_or_else(|| fallback.as_f64().unwrap());
    let value = (if round { value.round() } else { value }).clamp(min, max);
    object[key] = if round { json!(value as i64) } else { json!(value) };
}

fn choice(object: &mut Value, defaults: &Value, key: &str, allowed: &[&str]) {
    if !object[key].as_str().is_some_and(|s| allowed.contains(&s)) { object[key] = defaults[key].clone(); }
}

pub(crate) fn normalize(input: Value) -> Value {
    let defaults = crate::plugin_host::settings_remote::defaults();
    let mut result = defaults.clone();
    if let Some(source) = input.as_object() {
        for (key, value) in source { if defaults.get(key).is_some() { result[key] = value.clone(); } }
    }
    let formats = ["lrc","yrc","qrc","krc","trans","txt"];
    let mut order:Vec<String> = Vec::new();
    for value in result["localLyricFormatOrder"].as_array().into_iter().flatten().filter_map(Value::as_str).chain(formats) {
        if formats.contains(&value) && !order.iter().any(|item|item==value) { order.push(value.to_owned()); }
    }
    result["localLyricFormatOrder"]=json!(order);
    for key in ["musicSearchProviderOrder","lyricsSearchProviderOrder"] {
        let mut seen = std::collections::HashSet::new();
        result[key] = json!(result[key].as_array().into_iter().flatten().filter_map(Value::as_str)
            .filter(|id| !id.is_empty() && id.len() <= 256 && seen.insert(*id)).collect::<Vec<_>>());
    }
    for (key, fallback) in defaults.as_object().unwrap() {
        if fallback.is_boolean() && !result[key].is_boolean() { result[key] = fallback.clone(); }
        if fallback.is_string() {
            result[key] = result[key].as_str().map(|s| json!(s.trim())).unwrap_or_else(|| fallback.clone());
        }
    }
    for (key, min, max) in [("sleepTimerMinutes",1.,999.), ("lyricFontSize",14.,34.), ("audioCacheMaxMb",64.,51200.), ("searchHistoryLimit",1.,25.)] {
        number(&mut result, key, min, max, &defaults[key], true);
    }
    for (key, allowed) in [
        ("closeAction", &["exit", "tray"][..]),
        ("sleepTimerAction", &["stop", "exit", "finishTrack"]), ("qualityFallback", &["lower", "higher", "none"]),
        ("onlinePlaybackFailureAction", &["pause", "next"]),
    ] { choice(&mut result, &defaults, key, allowed); }
    if !color(&result["lyricFontColor"]) { result["lyricFontColor"] = defaults["lyricFontColor"].clone(); }
    for key in ["lyricHighlightColor", "lyricGlowColor"] { if !color(&result[key]) { result[key] = json!(""); } }
    let mut dirs = Vec::new();
    if let Some(items) = result["musicDirs"].as_array() {
        for path in items.iter().filter_map(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
            if !dirs.contains(&path.to_string()) { dirs.push(path.to_string()); }
        }
    }
    let primary = result["musicDir"].as_str().unwrap_or_default();
    if !primary.is_empty() && !dirs.iter().any(|p| p == primary) { dirs.insert(0, primary.into()); }
    result["musicDirs"] = json!(dirs);
    let cache = result["audioCacheDir"].as_str().unwrap_or_default();
    if cache.to_ascii_lowercase().starts_with("file:///") {
        if let Ok(url) = tauri::Url::parse(cache) {
            if let Ok(path) = url.to_file_path() { result["audioCacheDir"] = json!(path.to_string_lossy()); }
        }
    }
    let background_defaults = &defaults["lyricsBackground"];
    let mut background = background_defaults.clone();
    if let Some(values) = result["lyricsBackground"].as_object() {
        for (key, value) in values { if background.get(key).is_some() { background[key] = value.clone(); } }
    }
    for (key, fallback) in background_defaults.as_object().unwrap() {
        if fallback.is_string() { background[key] = background[key].as_str().map(|s| json!(s.trim())).unwrap_or_else(|| fallback.clone()); }
    }
    for (key, allowed) in [("source", &["cover", "color", "media", "wallpaper"][..]), ("colorMode", &["custom", "cover"]), ("mediaKind", &["image", "video"]), ("wallpaperProjectType", &["image", "video", "scene", "web", "application", "unknown"])] {
        choice(&mut background, background_defaults, key, allowed);
    }
    for key in ["color", "coverColor"] { if !color(&background[key]) { background[key] = background_defaults[key].clone(); } }
    for (key, min, max) in [("opacity",0.,1.), ("blur",0.,60.), ("windowOpacity",0.,1.), ("positionX",0.,100.), ("positionY",0.,100.), ("scale",1.,2.8)] {
        number(&mut background, key, min, max, &background_defaults[key], false);
    }
    result["lyricsBackground"] = background;
    let mut shortcuts = defaults["appShortcuts"].clone();
    for key in defaults["appShortcuts"].as_object().unwrap().keys() {
        if let Some(value) = result["appShortcuts"][key].as_str() { shortcuts[key] = json!(value.trim()); }
    }
    result["appShortcuts"] = shortcuts;
    for key in ["playlists", "recentPlayedTrackIds", "lastAddedMusicDir", "lastAddedTrackIds"] { result.as_object_mut().unwrap().remove(key); }
    result
}


