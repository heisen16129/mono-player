mod remote;
mod repair;
pub(super) use repair::recover;
pub(crate) mod display;
pub(crate) use remote::read_remote_cover_until;
use crate::api_response::ApiResponse;
use crate::plugin_host::artwork::models::CoverImage;
use crate::plugin_host::cache_host_service::files::{self as cache, mono_cache_dir};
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
use tauri::Manager;

static FAILED_EMBEDDED_COVER_KEYS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
const COVER_CACHE_VERSION: u8 = 2;
const DIGEST_HEADER: &[u8] = &[0xff, 0xd8, 0xff, 0xfe, 0, 34];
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
    pub(crate) thumbnail_url: String,
}



pub(crate) fn read_track_cover_original(path: String) -> ApiResponse<Option<String>> {
    ApiResponse::from_result((|| {
        let audio_path = Path::new(path.trim());
        if !file_storage::is_file(audio_path) {
            return Ok(None);
        }
        let Some(cover) = read_cover_uncached(audio_path)? else { return Ok(None); };
        if cover.data.len() > 32 * 1024 * 1024 {
            return Err("Cover image is too large.".to_string());
        }
        let mime = cover_mime_type_from_data(&cover.data)?;
        Ok(Some(format!("data:{mime};base64,{}", STANDARD.encode(cover.data))))
    })())
}

pub(crate) fn crop_cover_image(
    app: &tauri::AppHandle,
    request: CropCoverImageRequest,
) -> ApiResponse<CropCoverImageResult> {
    ApiResponse::from_result(
        crate::paths::data(app.path()).map_err(|err| err.to_string())
            .and_then(|root| crop_cover_image_in(&root, request)),
    )
}

fn crop_cover_image_in(
    root: &Path,
    request: CropCoverImageRequest,
) -> Result<CropCoverImageResult, String> {
    let output_dir = root.join("custom-covers");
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

    Ok(CropCoverImageResult {
        path: output_path.to_string_lossy().to_string(),
    })
}

pub(crate) fn cached_cover_files_in(
    cache_root: &Path,
    audio_path: &Path,
) -> Result<Option<CachedCoverFiles>, String> {
    let thumbnail_path = cover_thumbnail_cache_path(cache_root, audio_path)?;
    if file_storage::is_file(&thumbnail_path) {
        return Ok(Some(CachedCoverFiles { thumbnail_url: cover_asset_url(&thumbnail_path) }));
    }
    let Some(cover) = read_cover_uncached(audio_path)? else {
        return Ok(None);
    };
    write_cached_cover_files(cache_root, audio_path, &cover)
}

pub(crate) fn refresh_cached_cover_files_in(
    cache_root: &Path,
    audio_path: &Path,
) -> Result<Option<CachedCoverFiles>, String> {
    let Some(cover) = read_cover_uncached(audio_path)? else {
        return Ok(None);
    };
    write_cached_cover_files(cache_root, audio_path, &cover)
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
    cache_versioned(cache_root, audio_path, &cover).map(Some)
}

fn cache_versioned(cache_root: &Path, audio_path: &Path, cover: &CoverImage) -> Result<(String, [u8; 32]), String> {
    use sha2::{Digest, Sha256};
    let digest: [u8; 32] = Sha256::digest(&cover.data).into();

    let files = write_cached_cover_files(cache_root, audio_path, cover)?
        .ok_or("Cover cache is unavailable")?;
    let version = u64::from_be_bytes(digest[..8].try_into().expect("SHA-256 digest prefix"));
    Ok((display::versioned(&files.thumbnail_url, version), digest))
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
    write_cached_cover_files(cache_root, audio_path, &cover)
}

fn write_cached_cover_files(
    cache_root: &Path,
    audio_path: &Path,
    cover: &CoverImage,
) -> Result<Option<CachedCoverFiles>, String> {
    use sha2::{Digest, Sha256};

    let path = cover_thumbnail_cache_path(cache_root, audio_path)?;
    let digest = Sha256::digest(&cover.data);
    // Store the source digest in a JPEG comment so each thumbnail validates itself.
    let mut prefix = DIGEST_HEADER.to_vec();
    prefix.extend_from_slice(&digest);
    if !cache::get_cover(&path).is_ok_and(|bytes| bytes.starts_with(&prefix)) {
        let thumbnail = create_cover_thumbnail(&cover.data)?;
        prefix.extend_from_slice(&thumbnail[2..]);
        cache::store_cover(&path, &prefix).map_err(|err| err.to_string())?;
    }
    Ok(Some(CachedCoverFiles { thumbnail_url: cover_asset_url(&path) }))
}

fn cover_thumbnail_cache_path(cache_root: &Path, audio_path: &Path) -> Result<PathBuf, String> {
    let cache_dir = mono_cache_dir(cache_root).join("cover-thumbnails");
    file_storage::create_dir_all(&cache_dir).map_err(|err| err.to_string())?;
    Ok(cache_dir.join(format!("{}.jpg", cover_cache_key(audio_path))))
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

pub(super) fn read_cover_uncached(audio_path: &Path) -> Result<Option<CoverImage>, String> {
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
        image::ImageFormat::Gif => Ok("image/gif"),
        image::ImageFormat::Bmp => Ok("image/bmp"),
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

pub(crate) const SIDECAR_EXTENSIONS: [&str; 4] = ["jpg", "jpeg", "png", "webp"];

fn read_local_cover_image(audio_path: &Path) -> Result<Option<CoverImage>, String> {
    let Some(parent) = audio_path.parent() else {
        return Ok(None);
    };

    let mut candidates = Vec::new();

    if let Some(stem) = audio_path.file_stem().and_then(|value| value.to_str()) {
        for extension in SIDECAR_EXTENSIONS {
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


