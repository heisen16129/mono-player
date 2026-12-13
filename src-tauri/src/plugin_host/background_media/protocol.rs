//! Logical image routes resolve through saved business state, never caller file paths.
use tauri::{Manager, http::{Request, Response, Method}};
use std::io::Read;

fn configured_target(path:std::path::PathBuf,url:&tauri::Url)->Option<std::path::PathBuf>{
    let pairs:Vec<_>=url.query_pairs().collect();
    (pairs.len()==1 && pairs[0].0=="version" && pairs[0].1==path.to_string_lossy()).then_some(path)
}

pub(crate) fn project_url(id: &str) -> String {
    #[cfg(any(target_os="windows", target_os="android"))]
    let prefix="http://mono-image.localhost";
    #[cfg(not(any(target_os="windows", target_os="android")))]
    let prefix="mono-image://localhost";
    format!("{prefix}/project/{id}")
}

pub(crate) fn package_theme_url(plugin: &str, theme: &str, revision: &str, slot: &str) -> String {
    #[cfg(any(target_os="windows", target_os="android"))]
    let prefix="http://mono-image.localhost";
    #[cfg(not(any(target_os="windows", target_os="android")))]
    let prefix="mono-image://localhost";
    format!("{prefix}/theme-artwork/{plugin}/{theme}/{revision}/{slot}")
}

fn package_theme_artwork(app: &tauri::AppHandle, plugin: &str, theme: &str, revision: &str, slot: &str) -> Result<(&'static str,Vec<u8>),u16> {
    use super::super::{archive, commands::HostState, manifest, package, repository};
    use crate::models::plugin_host::DesiredState;
    if !manifest::valid_name(plugin) || !manifest::valid_name(theme) || revision.len()!=64
        || !revision.bytes().all(|b| b.is_ascii_hexdigit()) || !matches!(slot,"preview"|"background"|"video") {
        return Err(404);
    }
    let state=app.try_state::<HostState>().ok_or(503u16)?;
    let db=state.domains.as_ref().ok_or(503u16)?;
    let root=state.packages_root.as_deref().ok_or(503u16)?;
    let stored=repository::get(db,plugin).map_err(|_|503u16)?.ok_or(404u16)?;
    if stored.desired!=DesiredState::Enabled || stored.revision!=revision || stored.data_version!=stored.manifest.data_version {
        return Err(404);
    }
    let art=stored.manifest.themes.iter().find(|item| item.id==theme)
        .and_then(|item|item.artwork.as_ref()).ok_or(404u16)?;
    let path=match slot {
        "preview"=>&art.preview,
        "video"=>art.video.as_ref().ok_or(404u16)?,
        _=>&art.background,
    };
    let mut verified=archive::load(root,plugin,revision).map_err(|_|404u16)?;
    if verified.manifest!=stored.manifest { return Err(404); }
    let bytes=verified.files.remove(path).ok_or(404u16)?;
    let mime=if slot=="video" { package::theme_video_mime(path,&bytes) } else { package::theme_artwork_mime(&bytes) }
        .map_err(|_|415u16)?;
    Ok((mime,bytes))
}

pub(crate) fn response_for_carrier(app:&tauri::AppHandle,allowed:bool,request:Request<Vec<u8>>)->Response<Vec<u8>> {
    let result=(||->Result<(&str,Vec<u8>),u16>{
        if !allowed{return Err(403);}
        if request.method()!=Method::GET && request.method()!=Method::HEAD{return Err(405);}
        let url=tauri::Url::parse(&request.uri().to_string()).map_err(|_|404u16)?;
        let route:Vec<_>=url.path().trim_start_matches('/').split('/').collect();
        let path=match route.as_slice(){
            ["startup-preview",plugin,revision] if url.query().is_none()=>
                return super::super::startup_styles::preview(app,plugin,revision).map(|bytes| ("image/webp",bytes)),
            ["theme-artwork",plugin,theme,revision,slot] if url.query().is_none()=>
                return package_theme_artwork(app,plugin,theme,revision,slot),
            ["project",id] if id.len()==16 && id.bytes().all(|byte|byte.is_ascii_hexdigit()) && url.query().is_none()=>{
                let state=app.try_state::<crate::plugin_host::wallpaper_remote::wallpaper_engine::WallpaperEngineState>().ok_or(503u16)?;
                crate::plugin_host::wallpaper_remote::wallpaper_engine::project_preview_path(&state,id).ok_or(404u16)?
            },
            ["configured",slot]=>{
                let settings=crate::plugin_host::settings_remote::persistence::read(app).map_err(|_|503u16)?.unwrap_or_default();
                configured_target(super::resolve::configured(&settings,slot).ok_or(404u16)?,&url).ok_or(404u16)?
            },
            ["configured",style,background,slot]=>{
                let path=super::resolve::profile(app,style,background,slot).ok_or(404u16)?;
                configured_target(path,&url).ok_or(404u16)?
            },
            _=>return Err(404),
        };
        let host=app.try_state::<super::super::commands::HostState>().ok_or(503u16)?;
        let files={
            let life=host.lifecycle.lock().map_err(|_|503u16)?;
            let registry=host.remote_services.lock().map_err(|_|503u16)?;
            let binding=registry.rust_provider_binding("mono.background-media-host-service",super::SERVICE).ok_or(503u16)?;
            let lease=life.authorize(&binding.plugin_id,&binding.instance_id,None).map_err(|_|503u16)?.lease();
            super::super::storage_files::managed_scope(path.parent().ok_or(404u16)?.to_path_buf(),&life,&registry).map_err(|_|503u16)?.bound_to(lease)
        };
        let mut file=files.open(&path).map_err(|_|404u16)?;
        const LIMIT:u64=32*1024*1024;
        if file.len().map_err(|_|503u16)?>LIMIT{return Err(413);}
        let mut bytes=Vec::new();(&mut file).take(LIMIT+1).read_to_end(&mut bytes).map_err(|_|503u16)?;
        if bytes.len() as u64>LIMIT{return Err(413);}
        let mime=match image::guess_format(&bytes).map_err(|_|415u16)?{
            image::ImageFormat::Jpeg=>"image/jpeg",image::ImageFormat::Png=>"image/png",
            image::ImageFormat::Gif=>"image/gif",image::ImageFormat::WebP=>"image/webp",image::ImageFormat::Bmp=>"image/bmp",
            _=>return Err(415),
        };
        files.check().map_err(|_|503u16)?;Ok((mime,bytes))
    })();
    let(status,mime,bytes)=match result{Ok((mime,bytes))=>(200,mime,bytes),Err(status)=>(status,"text/plain",Vec::new())};
    if mime.starts_with("video/") {
        return video_response(&request, mime, bytes);
    }
    Response::builder().status(status).header("Content-Type",mime).header("Content-Length",bytes.len())
        .header("Access-Control-Allow-Origin","*").header("X-Content-Type-Options","nosniff").header("Cache-Control","no-store")
        .body(if request.method()==Method::HEAD{Vec::new()}else{bytes}).unwrap()
}



fn video_response(request: &Request<Vec<u8>>, mime: &str, bytes:Vec<u8>) -> Response<Vec<u8>> {
    let base = || Response::builder().header("Content-Type",mime)
        .header("Access-Control-Allow-Origin","*").header("X-Content-Type-Options","nosniff")
        .header("Accept-Ranges","bytes").header("Cache-Control","no-store");
    let size=bytes.len() as u64;
    let all=request.headers().get_all("Range");
    let mut values=all.iter();
    let first=values.next();
    let bounds=if values.next().is_some() {
        None
    } else if let Some(value)=first {
        value.to_str().ok().and_then(|s|super::super::storage_files::resource_range(Some(s),size))
    } else {
        super::super::storage_files::resource_range(None,size)
    };
    let Some((start,end))=bounds else {
        return base().status(416).header("Content-Range",format!("bytes */{size}"))
            .header("Content-Length","0").body(Vec::new()).unwrap();
    };
    let response=if first.is_some() {
        base().status(206).header("Content-Range",format!("bytes {start}-{end}/{size}"))
    } else { base().status(200) };
    response.header("Content-Length",end-start+1).body(if request.method()==Method::HEAD {
        Vec::new()
    } else if first.is_none() {
        bytes
    } else {
        bytes[start as usize..=end as usize].to_vec()
    }).unwrap()
}

#[cfg(test)]
mod theme_video_tests {
    use super::*;
    #[test]
    fn theme_video_supports_get_head_and_range() {
        let req = |method, range: Option<&str>| {
            let mut builder=Request::builder().method(method);
            if let Some(v)=range { builder=builder.header("Range",v); }
            builder.body(Vec::new()).unwrap()
        };
        let full=video_response(&req(Method::GET,None),"video/mp4",vec![0,1,2,3,4]);
        assert_eq!(full.status(),200);
        assert_eq!(full.body(), &[0,1,2,3,4]);
        let chunk=video_response(&req(Method::GET,Some("bytes=1-3")),"video/mp4",vec![0,1,2,3,4]);
        assert_eq!(chunk.status(),206);
        assert_eq!(chunk.headers()["content-range"],"bytes 1-3/5");
        assert_eq!(chunk.body(), &[1,2,3]);
        let head=video_response(&req(Method::HEAD,Some("bytes=-2")),"video/mp4",vec![0,1,2,3,4]);
        assert_eq!(head.headers()["content-length"],"2");
        assert!(head.body().is_empty());
        let bad=video_response(&req(Method::GET,Some("bytes=10-")),"video/mp4",vec![0,1,2,3,4]);
        assert_eq!(bad.status(),416);
        assert_eq!(bad.headers()["content-range"],"bytes */5");
    }
}
