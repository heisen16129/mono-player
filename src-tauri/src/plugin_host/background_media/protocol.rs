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

pub(crate) fn response_for_carrier(app:&tauri::AppHandle,allowed:bool,request:Request<Vec<u8>>)->Response<Vec<u8>> {
    let result=(||->Result<(&str,Vec<u8>),u16>{
        if !allowed{return Err(403);}
        if request.method()!=Method::GET && request.method()!=Method::HEAD{return Err(405);}
        let url=tauri::Url::parse(&request.uri().to_string()).map_err(|_|404u16)?;
        let route:Vec<_>=url.path().trim_start_matches('/').split('/').collect();
        let path=match route.as_slice(){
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
    Response::builder().status(status).header("Content-Type",mime).header("Content-Length",bytes.len())
        .header("Access-Control-Allow-Origin","*").header("X-Content-Type-Options","nosniff").header("Cache-Control","no-store")
        .body(if request.method()==Method::HEAD{Vec::new()}else{bytes}).unwrap()
}


