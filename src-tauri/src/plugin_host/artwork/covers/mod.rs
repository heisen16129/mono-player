mod remote;
pub(crate) mod display;
pub(crate) use remote::read_remote_cover_until;
use crate::api_response::ApiResponse;
use crate::plugin_host::artwork::models::CoverImage;
use crate::plugin_host::playback_remote::player::mono_cache_dir;
use crate::plugin_host::playback_remote::player::PlayerState;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use lofty::file::TaggedFileExt;
use serde::Deserialize;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashSet;
use crate::plugin_host::storage_files::local as file_storage;
use std::hash::{Hash, Hasher};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;
use tauri::State;

static FAILED_EMBEDDED_COVER_KEYS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
const COVER_CACHE_VERSION: u8 = 2;
const MAX_EDITED_COVER_SIZE: u32 = 1600;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CropCoverImageRequest {
    image_data_url: Option<String>,
    image_path: Option<String>,
    x: u32,
    y: u32,
    size: u32,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CropCoverImageResult {
    path: String,
}

pub(crate) struct CachedCoverFiles {
    pub(crate) original_url: String,
    pub(crate) thumbnail_url: String,
}



pub(crate) fn read_track_cover_original(
    state: State<'_, PlayerState>,
    path: String,
) -> ApiResponse<Option<String>> {
    ApiResponse::from_result((|| {
        let audio_path = PathBuf::from(path.trim());
        if !file_storage::is_file(&audio_path) {
            return Ok(None);
        }
        let cache_root = state.cache_dir()?;
        if cached_cover_files_in(&cache_root, &audio_path)?.is_none() {
            return Ok(None);
        }
        Ok(find_cached_cover_original_path(&cache_root, &audio_path)
            .map(|cover_path| display::url(&cover_path.to_string_lossy())))
    })())
}

pub(crate) fn crop_cover_image(
    state: State<'_, PlayerState>,
    request: CropCoverImageRequest,
) -> ApiResponse<CropCoverImageResult> {
    ApiResponse::from_result(
        state
            .cache_dir()
            .and_then(|root| crop_cover_image_in(&root, request)),
    )
}

fn crop_cover_image_in(
    root: &Path,
    request: CropCoverImageRequest,
) -> Result<CropCoverImageResult, String> {
    let cache_root = mono_cache_dir(root);
    let output_dir = cache_root.join("cover-originals");
    file_storage::create_dir_all(&output_dir).map_err(|err| err.to_string())?;
    let filename = format!("custom-{}.jpg", uuid::Uuid::new_v4());
    let output_path = output_dir.join(&filename);
    if let Some(image_data_url) = request.image_data_url.as_deref() {
        let encoded = image_data_url
            .strip_prefix("data:image/jpeg;base64,")
            .ok_or_else(|| "Invalid edited cover image.".to_string())?;
        if encoded.len() > 16 * 1024 * 1024 {
            return Err("Edited cover image is too large.".to_string());
        }
        let data = STANDARD.decode(encoded).map_err(|err| err.to_string())?;
        file_storage::write(&output_path, data).map_err(|err| err.to_string())?;
    } else {
        let image_path = request.image_path.as_deref().ok_or("Missing image path.")?;
        let image_path = PathBuf::from(image_path.trim());
        let image = image::load_from_memory(&file_storage::read(&image_path).map_err(|error|error.to_string())?).map_err(|error|error.to_string())?;
        let image_width = image.width();
        let image_height = image.height();
        if image_width == 0 || image_height == 0 {
            return Err("Invalid cover image.".to_string());
        }

        let max_size = image_width.min(image_height);
        let crop_size = request.size.clamp(1, max_size);
        let x = request.x.min(image_width.saturating_sub(crop_size));
        let y = request.y.min(image_height.saturating_sub(crop_size));
        let cropped = image.crop_imm(x, y, crop_size, crop_size).to_rgb8();
        let output = if crop_size > MAX_EDITED_COVER_SIZE {
            image::imageops::resize(
                &cropped,
                MAX_EDITED_COVER_SIZE,
                MAX_EDITED_COVER_SIZE,
                FilterType::Triangle,
            )
        } else {
            cropped
        };
        let mut encoded=Vec::new();
        let mut encoder = JpegEncoder::new_with_quality(&mut encoded, 92);
        encoder
            .encode_image(&output)
            .map_err(|err| err.to_string())?;
        file_storage::write(&output_path,&encoded).map_err(|error|error.to_string())?;
    }

    let thumbnail_dir = cache_root.join("cover-thumbnails");
    file_storage::create_dir_all(&thumbnail_dir).map_err(|err| err.to_string())?;
    let thumbnail_path = thumbnail_dir.join(filename);
    let data = file_storage::read(&output_path).map_err(|err| err.to_string())?;
    file_storage::write(&thumbnail_path, create_cover_thumbnail(&data)?).map_err(|err| err.to_string())?;
    Ok(CropCoverImageResult {
        path: output_path.to_string_lossy().to_string(),
    })
}

pub(crate) fn cached_cover_files_in(
    cache_root: &Path,
    audio_path: &Path,
) -> Result<Option<CachedCoverFiles>, String> {
    let thumbnail_path = cover_thumbnail_cache_path(cache_root, audio_path)?;
    let original_path = find_cached_cover_original_path(cache_root, audio_path);
    if file_storage::is_file(&thumbnail_path) {
        if let Some(original_path) = original_path {
            return cached_cover_files(&original_path, &thumbnail_path);
        }
    }
    let Some(cover) = read_cover_uncached(audio_path)? else {
        return Ok(None);
    };
    write_cached_cover_files(cache_root, audio_path, &cover, true)
}

pub(crate) fn refresh_cached_cover_files_in(
    cache_root: &Path,
    audio_path: &Path,
) -> Result<Option<CachedCoverFiles>, String> {
    let Some(cover) = read_cover_uncached(audio_path)? else {
        return Ok(None);
    };
    write_cached_cover_files(cache_root, audio_path, &cover, true)
}

pub(crate) fn scan_cover_in(
    cache_root: &Path,
    audio_path: &Path,
    embedded: Result<Option<CoverImage>, String>,
) -> Result<Option<(String, [u8; 32])>, String> {

    let cover = match embedded {
        Ok(Some(cover)) => Some(cover),
        Ok(None) => read_local_cover_image(audio_path)?,
        Err(error) => Some(read_local_cover_image(audio_path)?.ok_or(error)?),
    };

    let Some(cover) = cover else { return Ok(None); };
    use sha2::{Digest, Sha256};
    let digest: [u8; 32] = Sha256::digest(&cover.data).into();

    let original = cover_original_cache_path(cache_root, audio_path, &cover.mime_type)?;
    let thumbnail = cover_thumbnail_cache_path(cache_root, audio_path)?;
    let cache_hit = file_storage::is_file(&thumbnail)
        && file_storage::read(&original).is_ok_and(|bytes| bytes == cover.data);

    let files = if cache_hit {
        cached_cover_files(&original, &thumbnail)?
    } else {
        write_cached_cover_files(cache_root, audio_path, &cover, true)?
    };
    let files = files.ok_or("Cover cache is unavailable")?;
    let version = u64::from_be_bytes(digest[..8].try_into().expect("SHA-256 digest prefix"));
    Ok(Some((display::versioned(&files.thumbnail_url, version), digest)))
}

pub(crate) fn refresh_cached_cover_files_from_data_in(
    cache_root: &Path,
    audio_path: &Path,
    cover_data: &[u8],
) -> Result<Option<CachedCoverFiles>, String> {
    let mime_type = cover_mime_type_from_data(cover_data)?;
    let cover = CoverImage {
        mime_type: mime_type.to_string(),
        data: cover_data.to_vec(),
    };
    write_cached_cover_files(cache_root, audio_path, &cover, true)
}

fn write_cached_cover_files(
    cache_root: &Path,
    audio_path: &Path,
    cover: &CoverImage,
    overwrite: bool,
) -> Result<Option<CachedCoverFiles>, String> {
    let original_path = cover_original_cache_path(cache_root, audio_path, &cover.mime_type)?;
    let thumbnail_path = cover_thumbnail_cache_path(cache_root, audio_path)?;
    if overwrite || !file_storage::is_file(&thumbnail_path) {
        let thumbnail = create_cover_thumbnail(&cover.data)?;

        let result = file_storage::write(&thumbnail_path, thumbnail);

        result.map_err(|err| err.to_string())?;
    }
    if overwrite || !file_storage::is_file(&original_path) {

        let result = file_storage::write(&original_path, &cover.data);

        result.map_err(|err| err.to_string())?;
    }
    if overwrite {
        remove_other_cached_cover_originals(cache_root, audio_path, &original_path);
    }
    cached_cover_files(&original_path, &thumbnail_path)
}

fn cover_thumbnail_cache_path(cache_root: &Path, audio_path: &Path) -> Result<PathBuf, String> {
    let cache_dir = mono_cache_dir(cache_root).join("cover-thumbnails");
    file_storage::create_dir_all(&cache_dir).map_err(|err| err.to_string())?;
    Ok(cache_dir.join(format!("{}.jpg", cover_cache_key(audio_path))))
}

fn cover_original_cache_path(
    cache_root: &Path,
    audio_path: &Path,
    mime_type: &str,
) -> Result<PathBuf, String> {
    let cache_dir = mono_cache_dir(cache_root).join("cover-originals");
    file_storage::create_dir_all(&cache_dir).map_err(|err| err.to_string())?;
    Ok(cache_dir.join(format!(
        "{}.{}",
        cover_cache_key(audio_path),
        cover_extension(mime_type)
    )))
}

fn find_cached_cover_original_path(cache_root: &Path, audio_path: &Path) -> Option<PathBuf> {
    let cache_dir = mono_cache_dir(cache_root).join("cover-originals");
    let cache_key = cover_cache_key(audio_path);
    ["jpg", "png", "webp"]
        .into_iter()
        .map(|extension| cache_dir.join(format!("{cache_key}.{extension}")))
        .find(|path| file_storage::is_file(&path))
}

fn remove_other_cached_cover_originals(cache_root: &Path, audio_path: &Path, retained_path: &Path) {
    let cache_dir = mono_cache_dir(cache_root).join("cover-originals");
    let cache_key = cover_cache_key(audio_path);
    for extension in ["jpg", "png", "webp"] {
        let path = cache_dir.join(format!("{cache_key}.{extension}"));
        if path != retained_path && file_storage::is_file(&path) {
            let _ = file_storage::remove_file(path);
        }
    }
}

fn cached_cover_files(
    original_path: &Path,
    thumbnail_path: &Path,
) -> Result<Option<CachedCoverFiles>, String> {
    let original_url = cover_asset_url(original_path);
    let thumbnail_url = cover_asset_url(thumbnail_path);
    Ok(Some(CachedCoverFiles {
        original_url,
        thumbnail_url,
    }))
}

pub(crate) fn write_sidecar_cover_files(
    cache_root: &Path,
    audio_path: &Path,
    cover_path: &Path,
) -> Result<Option<CachedCoverFiles>, String> {
    if !file_storage::is_file(&audio_path) || !file_storage::is_file(&cover_path) {
        return Ok(None);
    }
    let Some(parent) = audio_path.parent() else {
        return Ok(None);
    };
    let Some(stem) = audio_path.file_stem().and_then(|value| value.to_str()) else {
        return Ok(None);
    };

    let data = file_storage::read(cover_path).map_err(|err| err.to_string())?;
    let mime_type = cover_mime_type(cover_path).unwrap_or("image/jpeg");
    let sidecar_path = parent.join(format!("{stem}.{}", cover_extension(mime_type)));
    file_storage::write(&sidecar_path, &data).map_err(|err| err.to_string())?;
    refresh_cached_cover_files_from_data_in(cache_root, audio_path, &data)
}

fn cover_asset_url(path: &Path) -> String {
    let path = path.to_string_lossy().replace('\\', "/");
    asset_url_from_path(&path)
}

#[cfg(any(target_os = "windows", target_os = "android"))]
fn asset_url_from_path(path: &str) -> String {
    format!("http://asset.localhost/{}", encode_uri_component(path))
}

#[cfg(not(any(target_os = "windows", target_os = "android")))]
fn asset_url_from_path(path: &str) -> String {
    format!("asset://localhost/{}", encode_uri_component(path))
}

fn encode_uri_component(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric()
            || matches!(
                byte,
                b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')'
            )
        {
            encoded.push(char::from(byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

fn read_cover_uncached(audio_path: &Path) -> Result<Option<CoverImage>, String> {
    if let Some(cover) = read_embedded_cover_image(audio_path)? {
        return Ok(Some(cover));
    }

    read_local_cover_image(audio_path)
}

fn read_embedded_cover_image(audio_path: &Path) -> Result<Option<CoverImage>, String> {
    let cache_key = cover_cache_key(audio_path);
    if embedded_cover_failed_before(&cache_key) {
        return Ok(None);
    }

    read_embedded_cover(audio_path).or_else(|_| {
        remember_failed_embedded_cover(cache_key);
        Ok(None)
    })
}

fn read_embedded_cover(audio_path: &Path) -> Result<Option<CoverImage>, String> {
    let tagged_file = file_storage::native_read(audio_path, |path| {
        crate::plugin_host::track_info_remote::metadata::read_tagged_file(path, "cover")
    })?;
    Ok(embedded_cover(&tagged_file))
}

pub(crate) fn embedded_cover(tagged_file: &lofty::file::TaggedFile) -> Option<CoverImage> {
    let tag = tagged_file.primary_tag().or_else(|| tagged_file.first_tag());
    tag.and_then(|tag| tag.pictures().first()).map(|picture| CoverImage {
        mime_type: picture.mime_type().map(|mime| mime.as_str().to_owned())
            .unwrap_or_else(|| "image/jpeg".to_owned()),
        data: picture.data().to_vec(),
    })
}

fn embedded_cover_failed_before(cache_key: &str) -> bool {
    FAILED_EMBEDDED_COVER_KEYS
        .get_or_init(|| Mutex::new(HashSet::new()))
        .lock()
        .map(|keys| keys.contains(cache_key))
        .unwrap_or(false)
}

fn remember_failed_embedded_cover(cache_key: String) {
    if let Ok(mut keys) = FAILED_EMBEDDED_COVER_KEYS
        .get_or_init(|| Mutex::new(HashSet::new()))
        .lock()
    {
        keys.insert(cache_key);
    }
}

fn create_cover_thumbnail(data: &[u8]) -> Result<Vec<u8>, String> {

    let image = image::load_from_memory(data);

    let image = image.map_err(|err| err.to_string())?;

    let thumbnail = resize_cover_thumbnail(image)?;


    let mut bytes = Vec::new();
    let mut cursor = Cursor::new(&mut bytes);
    let mut encoder = JpegEncoder::new_with_quality(&mut cursor, 82);
    encoder
        .encode_image(&thumbnail)
        .map_err(|err| err.to_string())?;

    Ok(bytes)
}

fn resize_cover_thumbnail(image: image::DynamicImage) -> Result<image::RgbImage, String> {
    use fast_image_resize::{images::Image, FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};

    const SIZE: u32 = 96;
    let (width, height) = (image.width(), image.height());
    let (pixels, pixel_type) = if image.color().has_alpha() {
        (image.into_rgba8().into_raw(), PixelType::U8x4)
    } else {
        (image.into_rgb8().into_raw(), PixelType::U8x3)
    };
    let source = Image::from_vec_u8(width, height, pixels, pixel_type).map_err(|error| error.to_string())?;
    let mut destination = Image::new(SIZE, SIZE, pixel_type);
    let options = ResizeOptions::new()
        .resize_alg(ResizeAlg::Convolution(FilterType::Bilinear))
        .fit_into_destination(Some((0.5, 0.5)))
        .use_alpha(false);
    Resizer::new().resize(&source, &mut destination, &options).map_err(|error| error.to_string())?;
    let pixels = destination.into_vec();
    if pixel_type == PixelType::U8x4 {
        image::RgbaImage::from_raw(SIZE, SIZE, pixels)
            .map(|thumbnail| image::DynamicImage::ImageRgba8(thumbnail).into_rgb8())
            .ok_or_else(|| "Invalid cover thumbnail".to_owned())
    } else {
        image::RgbImage::from_raw(SIZE, SIZE, pixels).ok_or_else(|| "Invalid cover thumbnail".to_owned())
    }
}

#[cfg(test)]
mod thumbnail_tests {
    use super::*;

    #[test]
    fn simd_thumbnail_crops_wide_images_to_the_center() {
        let source = image::RgbImage::from_fn(288, 96, |x, _| {
            if (96..192).contains(&x) { image::Rgb([0, 255, 0]) }
            else { image::Rgb([255, 0, 0]) }
        });
        let thumbnail = resize_cover_thumbnail(image::DynamicImage::ImageRgb8(source)).unwrap();
        assert_eq!(thumbnail.dimensions(), (96, 96));
        assert!(thumbnail.pixels().all(|pixel| *pixel == image::Rgb([0, 255, 0])));
    }
}

fn cover_mime_type_from_data(data: &[u8]) -> Result<&'static str, String> {
    match image::guess_format(data).map_err(|err| err.to_string())? {
        image::ImageFormat::Jpeg => Ok("image/jpeg"),
        image::ImageFormat::Png => Ok("image/png"),
        image::ImageFormat::WebP => Ok("image/webp"),
        _ => Err("Unsupported artwork image format.".to_string()),
    }
}

pub(crate) fn cover_cache_key(audio_path: &Path) -> String {
    let mut hasher = DefaultHasher::new();
    COVER_CACHE_VERSION.hash(&mut hasher);
    audio_path.to_string_lossy().hash(&mut hasher);
    if let Ok(metadata) = file_storage::metadata(audio_path) {
        metadata.len().hash(&mut hasher);
        metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_secs())
            .hash(&mut hasher);
    }
    format!("{:016x}", hasher.finish())
}

fn read_local_cover_image(audio_path: &Path) -> Result<Option<CoverImage>, String> {
    let Some(parent) = audio_path.parent() else {
        return Ok(None);
    };

    let mut candidates = Vec::new();

    if let Some(stem) = audio_path.file_stem().and_then(|value| value.to_str()) {
        for extension in ["jpg", "jpeg", "png", "webp"] {
            candidates.push(parent.join(format!("{stem}.{extension}")));
        }
    }

    let Some(cover_path) = candidates.into_iter().find(|path| file_storage::is_file(&path)) else {
        return Ok(None);
    };

    let mime_type = cover_mime_type(&cover_path)
        .unwrap_or("image/jpeg")
        .to_string();
    let data = file_storage::read(&cover_path).map_err(|err| err.to_string())?;

    Ok(Some(CoverImage { mime_type, data }))
}

fn cover_mime_type(path: &Path) -> Option<&'static str> {
    match path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg") | Some("jpeg") => Some("image/jpeg"),
        Some("png") => Some("image/png"),
        Some("webp") => Some("image/webp"),
        _ => None,
    }
}

fn cover_extension(mime_type: &str) -> &'static str {
    match mime_type.to_ascii_lowercase().as_str() {
        "image/png" => "png",
        "image/webp" => "webp",
        _ => "jpg",
    }
}


