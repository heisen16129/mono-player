use crate::models::plugin_host::{HostError,Result};
use super::schema::Schema;
use serde_json::Value;
use base64::{Engine,engine::general_purpose::STANDARD};
pub(crate) fn methods()->Value{serde_json::from_str(include_str!("../../../../packages/plugin-contracts/schemas/cover-provider.json")).expect("compiled cover provider schema")}
pub(crate) fn method_policy()->std::collections::BTreeMap<String,Vec<String>>{std::collections::BTreeMap::from([("resolve".into(),vec!["source.use".into(),"source.cover.read".into()])])}
pub(crate) fn resolved_url(value:&Value,runtime:crate::models::plugin_host::remote::ProviderRuntime)->Result<Option<String>>{
    if runtime==crate::models::plugin_host::remote::ProviderRuntime::HostJs && (value.is_null() || value.get("url").is_some()){
        if value.is_null(){return Ok(None);}
        let url=value["url"].as_str().ok_or_else(invalid)?;
        let parsed=tauri::Url::parse(url).map_err(|_|invalid())?;
        if !matches!(parsed.scheme(),"http"|"https") || parsed.host_str().is_none() || !parsed.username().is_empty() || parsed.password().is_some(){return Err(invalid());}
        return Ok(Some(url.into()));
    }
    validate("resolve",value,true)?;
    Ok(Some(format!("data:{};base64,{}",value["mimeType"].as_str().unwrap(),value["data"].as_str().unwrap())))
}
fn invalid()->HostError{HostError::invalid("Invalid cover provider value")}
pub(crate) fn validate(method:&str,value:&Value,output:bool)->Result<()> {
    if method!="resolve"{return Err(invalid());}
    let methods=methods();let schema=Schema::parse(&methods[method][if output{"output"}else{"input"}]).ok_or_else(invalid)?;
    if !schema.accepts(value){return Err(invalid());}
    if !output {if value["track"]["id"].as_str().is_none_or(|id|id.chars().any(char::is_control)){return Err(invalid());}return Ok(());}
    let data=value["data"].as_str().ok_or_else(invalid)?;let bytes=STANDARD.decode(data).map_err(|_|invalid())?;
    if bytes.len()>32768 || STANDARD.encode(&bytes)!=data{return Err(invalid());}
    let format=image::guess_format(&bytes).map_err(|_|invalid())?;
    let mime=match format{image::ImageFormat::Jpeg=>"image/jpeg",image::ImageFormat::Png=>"image/png",image::ImageFormat::WebP=>"image/webp",_=>return Err(invalid())};
    if value["mimeType"]!=mime{return Err(invalid());}
    let mut reader=image::ImageReader::with_format(std::io::Cursor::new(bytes),format);let mut limits=image::Limits::default();limits.max_alloc=Some(8*1024*1024);reader.limits(limits);
    let (width,height)=reader.into_dimensions().map_err(|_|invalid())?;
    if width==0||height==0||u64::from(width)*u64::from(height)>4_194_304{return Err(invalid());}Ok(())
}

