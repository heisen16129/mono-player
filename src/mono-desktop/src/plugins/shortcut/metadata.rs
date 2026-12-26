//! Presentation rules owned by the shortcut plugin, not Remote contract core.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{Value,json};
pub const EXTENSION:&str="mono.shortcuts";
pub fn valid_shortcut_icon_url(value: &str) -> bool {
    if value.starts_with("https://") {
        return value.len() <= 2048
            && value.parse::<http::Uri>().is_ok_and(|url| url.authority().is_some_and(|a| !a.host().is_empty() && !a.as_str().contains('@')))
            && !value.chars().any(|ch| ch.is_whitespace() || ch.is_control());
    }
    let Some((mime, encoded)) = value.split_once(',') else { return false; };
    matches!(mime, "data:image/png;base64" | "data:image/webp;base64" | "data:image/jpeg;base64")
        && !encoded.is_empty() && encoded.len() <= 24 * 1024 && STANDARD.decode(encoded).is_ok()
}
pub fn descriptor(id:&str,metadata:&Value)->Option<Value>{
 if !super::valid_name(id){return None;}
 let fields=metadata.as_object()?;
 if fields.iter().any(|(key,value)|match key.as_str(){
  "icon"=>!value.as_str().is_some_and(super::valid_name),
  "iconUrl"=>!value.as_str().is_some_and(valid_shortcut_icon_url),
  "label"|"labelKey"=>!value.as_str().is_some_and(|text|!text.trim().is_empty()&&text.chars().count()<=128&&!text.chars().any(char::is_control)),
  _=>true
 }){return None;}
 let mut value=fields.clone();value.insert("id".into(),json!(id));Some(Value::Object(value))
}
#[cfg(test)]mod tests{use super::*;#[test]fn validates_only_shortcut_metadata(){assert_eq!(descriptor("fixture",&json!({"label":"Action"})).unwrap()["id"],"fixture");assert!(descriptor("fixture",&json!({"iconUrl":"file:///private"})).is_none());assert!(descriptor("fixture",&json!({"unknown":true})).is_none());}}
