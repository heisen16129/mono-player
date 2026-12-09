//! Stable display addresses contain a cache area and filename, never a disk path.
use serde::{Serialize, Serializer};

pub(crate) fn parts(value: &str) -> Option<(String, String)> {
    let decoded = if value.contains("://") {
        let url = tauri::Url::parse(value).ok()?;
        let local = matches!(url.scheme(), "file" | "asset" | "mono-image")
            || matches!(url.host_str(), Some("asset.localhost" | "mono-image.localhost"));
        if !local || url.fragment().is_some() { return None; }
        if url.query_pairs().any(|(key, value)| !(((key == "monoCoverVersion" || key == "_r") && !value.is_empty() && value.bytes().all(|byte|byte.is_ascii_digit())) || (key == "original" && value == "1"))) { return None; }
        percent_encoding::percent_decode_str(url.path()).decode_utf8().ok()?.into_owned()
    } else { value.to_owned() };
    let normalized = decoded.replace('\\', "/");
    let mut parts = normalized.rsplit('/');
    let name = parts.next()?;
    let area = parts.next()?;
    if !matches!(area, "cover-originals" | "cover-thumbnails" | "custom-covers") || name.is_empty()
        || name.len() > 255 || name.contains([':', '\0', '?', '#']) { return None; }
    let extension = name.rsplit('.').next()?.to_ascii_lowercase();
    if !matches!(extension.as_str(), "jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp") { return None; }
    Some((area.to_owned(), name.to_owned()))
}

pub(crate) fn url(value: &str) -> String {
    let Some((area, name)) = parts(value) else { return value.to_owned(); };
    let name = percent_encoding::utf8_percent_encode(&name, percent_encoding::NON_ALPHANUMERIC);
    #[cfg(any(target_os = "windows", target_os = "android"))]
    let prefix = "http://mono-image.localhost";
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    let prefix = "mono-image://localhost";
    let version = tauri::Url::parse(value).ok().and_then(|url| url.query().map(str::to_owned));
    format!("{prefix}/{area}/{name}{}", version.map(|query|format!("?{query}")).unwrap_or_default())
}

pub(crate) fn serialize<S: Serializer>(value: &Option<String>, serializer: S) -> Result<S::Ok, S::Error> {
    value.as_deref().map(url).serialize(serializer)
}

pub(crate) fn versioned(value: &str, version: u64) -> String {
    let display = url(value);
    let Ok(mut address) = tauri::Url::parse(&display) else { return display; };
    if parts(&display).is_none() { return display; }
    address.set_query(None);
    address.query_pairs_mut().append_pair("monoCoverVersion", &version.to_string());
    address.to_string()
}

















#[cfg(test)]
mod tests {
    #[test]
    fn original_and_refresh_options_preserve_cache_identity() {
        let source="http://mono-image.localhost/cover-thumbnails/cover.jpg?original=1&_r=2&monoCoverVersion=3";
        assert_eq!(super::parts(source),Some(("cover-thumbnails".into(),"cover.jpg".into())));
        assert!(super::parts("http://mono-image.localhost/cover-thumbnails/cover.jpg?original=other").is_none());
        assert!(super::parts("http://mono-image.localhost/cover-thumbnails/cover.jpg?path=other").is_none());
    }
}
