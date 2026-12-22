use crate::models::plugin_host::{ErrorCode,HostError,Result,ServiceExport};
use super::schema::Schema;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;
use std::collections::BTreeMap;
#[derive(Clone,Copy,PartialEq,Eq)]pub(crate) enum Kind{Generic,MusicV3,LyricsV1,CoverV1}
#[derive(Clone)]pub(crate) struct Contract{pub input:Schema,pub output:Schema,pub kind:Kind}
fn invalid()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Remote service contract is invalid")}

pub(crate) fn valid_shortcut_icon_url(value: &str) -> bool {
    if value.starts_with("https://") {
        return value.len() <= 2048
            && tauri::Url::parse(value).is_ok_and(|url| {
                url.host_str().is_some() && url.username().is_empty() && url.password().is_none()
            })
            && !value.chars().any(|ch| ch.is_whitespace() || ch.is_control());
    }
    let Some((mime, encoded)) = value.split_once(',') else { return false; };
    matches!(mime, "data:image/png;base64" | "data:image/webp;base64" | "data:image/jpeg;base64")
        && !encoded.is_empty() && encoded.len() <= 24 * 1024 && STANDARD.decode(encoded).is_ok()
}
pub(super) fn wire_methods(methods: &Value) -> Value {
 let mut wire = methods.clone();
 if let Some(methods) = wire.as_object_mut() {
  for method in methods.values_mut().filter_map(Value::as_object_mut) {
   method.remove("shortcut");
  }
 }
 wire
}
pub(crate) fn methods(value:&Value,exports:&[ServiceExport])->Result<BTreeMap<String,BTreeMap<String,Contract>>>{
 let services=value.as_array().ok_or_else(invalid)?;if services.len()!=exports.len(){return Err(invalid());}let mut methods=BTreeMap::new();
 let mut shortcut_ids = std::collections::HashSet::new();
 for service in services{
  let object=service.as_object().ok_or_else(invalid)?;if !(3..=5).contains(&object.len()) || object.keys().any(|key|!matches!(key.as_str(),"serviceId"|"version"|"methods"|"events"|"mcp")){return Err(invalid());}event_schemas(service)?;super::mcp::validate(service)?;
  let id=service["serviceId"].as_str().ok_or_else(invalid)?;let declaration=exports.iter().find(|item|item.service_id==id).ok_or_else(invalid)?;if service["version"]!=declaration.version{return Err(invalid());}
  let entries=service["methods"].as_object().ok_or_else(invalid)?;if entries.is_empty() || entries.len()>64{return Err(invalid());}
  let wire = wire_methods(&service["methods"]);
  let kind=if service["version"]=="3.0.0" && wire==super::music::methods(){Kind::MusicV3}else if service["version"]=="1.0.0" && super::lyrics::matches_methods(&wire){Kind::LyricsV1}else if service["version"]=="1.0.0" && wire==super::covers::methods(){Kind::CoverV1}else{Kind::Generic};
  let mut contracts=BTreeMap::new();for (name,contract) in entries{
   if name.is_empty() || name.len()>64 || !name.as_bytes()[0].is_ascii_lowercase() || !name.bytes().all(|byte|byte.is_ascii_alphanumeric() || matches!(byte,b'_'|b'-')) || matches!(name.as_str(),"constructor"|"prototype"|"__proto__"|"then"|"toJSON"){return Err(invalid());}
   let contract=contract.as_object().ok_or_else(invalid)?;if contract.keys().any(|key| !matches!(key.as_str(), "input" | "output" | "shortcut")) || !contract.get("input").is_some_and(Value::is_object) || !contract.get("output").is_some_and(Value::is_object){return Err(invalid());}
   if let Some(shortcut) = contract.get("shortcut") {
    let declaration = shortcut.as_object().ok_or_else(invalid)?;
    if !shortcut["id"].as_str().is_some_and(|id| crate::plugin_host::manifest::valid_name(id) && shortcut_ids.insert(id))
        || declaration.iter().any(|(key, value)| key != "id" &&
            (if key == "icon" { !value.as_str().is_some_and(crate::plugin_host::manifest::valid_name) }
             else if key == "iconUrl" { !value.as_str().is_some_and(valid_shortcut_icon_url) }
             else { !matches!(key.as_str(), "label" | "labelKey") || !value.as_str().is_some_and(|text| !text.trim().is_empty() && text.chars().count() <= 128 && !text.chars().any(char::is_control)) })) {
        return Err(invalid());
    }
   }
   contracts.insert(name.clone(),Contract{input:Schema::parse(&contract["input"]).ok_or_else(invalid)?,output:Schema::parse(&contract["output"]).ok_or_else(invalid)?,kind});
  }
  if methods.insert(id.into(),contracts).is_some(){return Err(invalid());}
 }Ok(methods)
}
pub(crate) fn event_schemas(service:&Value)->Result<BTreeMap<String,Schema>>{
 let Some(value)=service.get("events")else{return Ok(BTreeMap::new());};let entries=value.as_object().filter(|v|v.len()<=32).ok_or_else(invalid)?;
 entries.iter().map(|(name,schema)|{
  if name.is_empty() || name.len()>64 || !name.as_bytes()[0].is_ascii_lowercase() || !name.bytes().all(|v|v.is_ascii_alphanumeric() || matches!(v,b'_'|b'-')) || matches!(name.as_str(),"constructor"|"prototype"|"__proto__"|"then"|"toJSON"){return Err(invalid());}
  Ok((name.clone(),Schema::parse(schema).ok_or_else(invalid)?))
 }).collect()
}

