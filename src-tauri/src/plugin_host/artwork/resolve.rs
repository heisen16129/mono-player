use std::path::{Path,PathBuf,Component};
use super::super::storage_files::local;

/// Decode a cover reference, then restrict it to one of the host's two flat cover directories.
pub(super) fn reference(root:&Path,data_root:&Path,artwork:&str)->Option<PathBuf>{
    if let Ok(url)=tauri::Url::parse(artwork){
        if (url.scheme()=="mono-image" && url.host_str()==Some("localhost")) || (matches!(url.scheme(),"http"|"https") && url.host_str()==Some("mono-image.localhost")){
            if !url.username().is_empty() || url.password().is_some() || url.port().is_some(){return None;}
            let (area,name)=crate::plugin_host::artwork::covers::display::parts(artwork)?;
            return Some(if area=="custom-covers" { data_root } else { root }.join(area).join(name));
        }
    }
    let path=if artwork.starts_with("file:"){
        let url=tauri::Url::parse(artwork).ok()?;if url.query().is_some() || url.fragment().is_some(){return None;}url.to_file_path().ok()?
    }else if artwork.starts_with("http://asset.localhost/") || artwork.starts_with("https://asset.localhost/") || artwork.starts_with("asset://localhost/"){
        let url=tauri::Url::parse(artwork).ok()?;
        if !url.username().is_empty() || url.password().is_some() || url.port().is_some() || url.query().is_some() || url.fragment().is_some(){return None;}
        let decoded=percent_encoding::percent_decode_str(url.path().strip_prefix('/')?).decode_utf8().ok()?;
        if cfg!(windows){PathBuf::from(decoded.replace('/',"\\"))}else{PathBuf::from(decoded.as_ref())}
    }else{PathBuf::from(artwork)};
    if !path.is_absolute() || path.components().any(|part|matches!(part,Component::ParentDir|Component::CurDir)){return None;}
    let parent=path.parent()?;
    let area=["cover-originals","cover-thumbnails","custom-covers"].into_iter().find(|area|{
        let expected=if *area=="custom-covers" { data_root } else { root }.join(area);
        if cfg!(windows){parent.to_string_lossy().replace('\\',"/").to_lowercase()==expected.to_string_lossy().replace('\\',"/").to_lowercase()}else{parent==expected}
    })?;
    let name=path.file_name()?.to_str()?;
    if name.contains([':', '\\', '/', '\0']) || name.len()>255{return None;}
    if !matches!(path.extension()?.to_str()?.to_ascii_lowercase().as_str(),"jpg"|"jpeg"|"png"|"webp"|"gif"|"bmp"){return None;}
    Some(if area=="custom-covers" { data_root } else { root }.join(area).join(name))
}
pub(super) fn original(root:&Path,path:&Path)->Option<PathBuf>{
    if path.parent()?!=root.join("cover-thumbnails"){return None;}
    let stem=path.file_stem()?.to_str()?;
    ["jpg","png","webp","jpeg","gif","bmp"].into_iter().map(|extension|root.join("cover-originals").join(format!("{stem}.{extension}"))).find(|path|local::is_file(path))
}

