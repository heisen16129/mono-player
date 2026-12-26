//! Narrow native desktop effects invoked by the authenticated host connection.
use serde_json::{json,Value};use tauri::{Manager,WebviewWindow,WebviewWindowBuilder,WebviewUrl};
use crate::plugin_host::wallpaper_backend::platform as wallpaper;
use crate::wire_types::{ErrorCode,HostError,Result as NativeResult};
fn window(app:&tauri::AppHandle,label:&str)->NativeResult<WebviewWindow>{app.get_webview_window(label).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,format!("Window {label} unavailable")))}
fn text<'a>(value:&'a Value,key:&str)->NativeResult<&'a str>{value[key].as_str().ok_or_else(||HostError::invalid(format!("Missing {key}")))}
pub(crate) fn call(app:&tauri::AppHandle,method:&str,params:Value)->NativeResult<Value>{
    match method{
        "file.select"=>select(app,params),
        "wallpaperMode.active"=>Ok(json!(wallpaper::active_plugin())),
        "wallpaperMode.closeFor"=>wallpaper::close_for(app,text(&params,"pluginId")?,text(&params,"revision")?).map(|_|Value::Null),
        "wallpaperMode.change"=>wallpaper::change_wallpaper(window(app,"main")?,text(&params,"pluginId")?.into(),text(&params,"revision")?.into(),text(&params,"action")?.into(),params["monitor"].as_u64().map(|v|v as usize)),
        "window.geometry"=>{let w=window(app,"main")?;let size=w.inner_size().map_err(|e|e.to_string())?;let position=w.outer_position().map_err(|e|e.to_string())?;Ok(json!({"hwnd":w.hwnd().map_err(|e|e.to_string())?.0 as isize,"size":{"width":size.width,"height":size.height},"position":{"x":position.x,"y":position.y}}))},
        "wallpaperPreview.focus"=>{let label=text(&params,"label")?;if !label.starts_with("wallpaper-web-preview-"){return Err(HostError::invalid("Invalid wallpaper preview label"));}if let Some(w)=app.get_webview_window(label){w.set_focus().map_err(|e|e.to_string())?;}Ok(Value::Null)},
        "wallpaperPreview.open"=>open_preview(app,params),
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown desktop platform method")),
    }
}
fn open_preview(app:&tauri::AppHandle,params:Value)->NativeResult<Value>{
    let label=text(&params,"label")?;if !label.starts_with("wallpaper-web-preview-")||label.len()>80{return Err(HostError::invalid("Invalid wallpaper preview label"));}
    let url=tauri::Url::parse(text(&params,"url")?).map_err(|_|HostError::invalid("Invalid wallpaper preview URL"))?;
    let permitted=|u:&tauri::Url|u.scheme()=="http"&&u.host_str()==Some("wallpaper-web.localhost")&&u.port().is_none()&&u.username().is_empty()&&u.password().is_none();
    if !permitted(&url){return Err(HostError::new(ErrorCode::PermissionDenied,"Invalid wallpaper preview URL"));}
    let main=window(app,"main")?;
    let title=text(&params,"title")?;crate::ipc::register_window(app,label,mono_ipc_protocol::desktop::WindowScope::Resource)?;
    let result=WebviewWindowBuilder::new(app,label,WebviewUrl::External(url)).title(title).inner_size(1100.0,700.0).min_inner_size(640.0,400.0).center().incognito(true).devtools(false).disable_drag_drop_handler().on_navigation(permitted).on_new_window(|_,_|tauri::webview::NewWindowResponse::Deny).parent(&main).and_then(|builder|builder.build());
    if let Err(error)=result{crate::ipc::unregister_window(app,label);return Err(error.to_string().into());}
    Ok(Value::Null)
}
fn select(app:&tauri::AppHandle,params:Value)->NativeResult<Value>{
    use tauri_plugin_dialog::{DialogExt,FilePath};
    let mut dialog=app.dialog().file();if let Some(title)=params["title"].as_str(){dialog=dialog.set_title(title);}
    for filter in params["filters"].as_array().into_iter().flatten(){if let Some(name)=filter["name"].as_str(){let ext=filter["extensions"].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>();dialog=dialog.add_filter(name,&ext);}}
    let(tx,rx)=std::sync::mpsc::sync_channel(1);let callback=move|values:Option<Vec<FilePath>>|{let result=values.map(|paths|paths.into_iter().map(|path|path.into_path().map_err(|e|e.to_string()).and_then(|path|path.into_os_string().into_string().map_err(|_|"Invalid local path".into()))).collect::<Result<Vec<_>,String>>()).transpose();let _=tx.send(result);};
    match(params["kind"].as_str().unwrap_or(""),params["multiple"]==true){("files",true)=>dialog.pick_files(callback),("folders",true)=>dialog.pick_folders(callback),("folders",false)=>dialog.pick_folder(move|value|callback(value.map(|v|vec![v]))),("files",false)=>dialog.pick_file(move|value|callback(value.map(|v|vec![v]))),_=>return Err(HostError::invalid("Invalid selection options"))};
    Ok(json!(rx.recv_timeout(std::time::Duration::from_secs(600)).map_err(|_|"File selection timed out".to_owned())??))
}
