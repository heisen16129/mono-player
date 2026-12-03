use serde_json::Value;
use tauri::AppHandle;

pub(crate) struct Reference { domain:String, version:u8, table:String, key:String }

pub(crate) fn appearance_key(id:&str)->Option<String>{
    (!id.is_empty() && id.len()<=128 && id.bytes().all(|b|b.is_ascii_alphanumeric() || b"._-".contains(&b)))
        .then(||format!("lyrics.appearance.{id}"))
}

fn key(reference:&Reference)->Result<String,String> {
    if reference.version!=1 {return Err("Unsupported application domain version".into());}
    match (reference.domain.as_str(),reference.table.as_str(),reference.key.as_str()) {
        ("player-settings","settings","global")=>Ok("mono-player-settings".into()),
        ("theme","settings","startup-background")=>Ok("mono-player-startup-bg".into()),
        ("desktop-lyrics","settings","appearance")=>Ok("desktop-lyrics.appearance".into()),
        ("desktop-lyrics","settings","position")=>Ok("desktopLyrics.position".into()),
        ("lyrics-renderer","settings","selection")=>Ok("lyrics-renderer.host".into()),
        ("layout","settings","library-panel-width")=>Ok("layout.libraryPanelWidth".into()),
        ("lyrics-renderer","appearances",id)=>appearance_key(id).ok_or_else(||"Invalid lyrics style ID".into()),
        ("lyrics-renderer","configs",id) if !id.is_empty() && id.len()<=128 && id.bytes().all(|b|b.is_ascii_alphanumeric() || b"._-".contains(&b))=>Ok(format!("lyrics.renderer.{id}")),
        _=>Err("Application domain record is not exposed".into()),
    }
}
fn validate(reference:&Reference,value:&Value)->Result<(),String> {
    let number=|field:&str,min:f64,max:f64|value.get(field).and_then(Value::as_f64).is_some_and(|n|n.is_finite() && n>=min && n<=max);
    let exact_fields=|names:&[&str]|value.as_object().is_some_and(|map|map.len()==names.len() && names.iter().all(|name|map.contains_key(*name)));
    let valid=match (reference.domain.as_str(),reference.key.as_str()) {
        ("theme",_)=>value.as_str().is_some_and(|s|s.len()<=1024),
        ("desktop-lyrics","position")=>exact_fields(&["x","y"]) && number("x",i32::MIN as f64,i32::MAX as f64) && number("y",i32::MIN as f64,i32::MAX as f64),
        ("desktop-lyrics","appearance")=>(exact_fields(&["locked","scale","opacity"]) || (exact_fields(&["locked","scale","opacity","style"]) && value["style"].as_str().is_some_and(|style|(style.strip_prefix("plugin:").is_some_and(|id|super::super::super::manifest::valid_name(id) && !id.starts_with("mono.")) || matches!(style,"floating"|"minimal"|"cinematic"|"magazine"|"ticket"|"journal"|"sticky"|"ink"|"guofeng"|"ancient"|"vinyl"|"cd"|"polaroid"|"receipt"|"swiss"))))) && value["locked"].is_boolean() && number("scale",0.75,1.5) && number("opacity",0.2,1.0),
        ("layout",_)=>value.as_f64().is_some_and(|n|n==0.0 || (220.0..=260.0).contains(&n)),
        ("lyrics-renderer",_) if reference.table=="appearances"=>value.is_object() && value.pointer("/backgrounds/urls").and_then(Value::as_array).is_none_or(|items|items.iter().all(|item|item["url"].as_str().and_then(|raw|reqwest::Url::parse(raw).ok()).is_some_and(|url|matches!(url.scheme(),"http"|"https") && url.username().is_empty() && url.password().is_none()))),
        ("lyrics-renderer",_) if reference.table=="configs"=>value.is_object(),
        ("lyrics-renderer",_)=>exact_fields(&["rendererId"]) && value["rendererId"].as_str().is_some_and(|s|!s.is_empty() && s.len()<=128),
        _=>false,
    };
    if !valid || serde_json::to_vec(value).map_err(|e|e.to_string())?.len()>64*1024{return Err("Invalid application domain value".into());}
    Ok(())
}
pub(crate) fn read(app:&AppHandle,domain:&str,table:&str,key_name:&str)->Result<Option<Value>,String> {
    let reference=Reference{domain:domain.into(),version:1,table:table.into(),key:key_name.into()};
    let key = key(&reference)?;
    if key == crate::plugin_host::settings_remote::normalize::KEY {
        crate::plugin_host::settings_remote::persistence::read(app)
    } else {
        crate::plugin_host::storage::application::store::read_value(app,&key).map_err(|error|error.to_string())
    }
}
pub(crate) fn write(app:&AppHandle,domain:&str,table:&str,key_name:&str,value:Value)->Result<(),String> {
    let reference=Reference{domain:domain.into(),version:1,table:table.into(),key:key_name.into()};
    let key=key(&reference)?;validate(&reference,&value)?;
    crate::plugin_host::storage::application::store::update_values(app,|values|{values.insert(key,value);Ok(())})
}



pub(crate) fn validate_value(domain:&str,table:&str,key:&str,value:&Value)->Result<(),String>{validate(&Reference{domain:domain.into(),version:1,table:table.into(),key:key.into()},value)}
