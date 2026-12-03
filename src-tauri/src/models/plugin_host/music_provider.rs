use super::time::MediaSeconds;
use serde::{Deserialize,Serialize};
#[derive(Deserialize)]#[serde(deny_unknown_fields)]pub(crate) struct Track{pub id:String,pub title:String,pub artists:Vec<String>,pub album:String,pub duration:Option<MediaSeconds>,pub artwork:Option<String>,#[serde(rename="sourceRaw")]pub source_raw:Option<serde_json::Value>}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]pub(crate) struct SearchPage{pub tracks:Vec<Track>,pub next_cursor:Option<String>}
#[derive(Clone,Serialize,Deserialize)]#[serde(deny_unknown_fields)]pub(crate) struct Quality{pub id:String,pub name:String,pub available:bool}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]pub(crate) struct Qualities{pub options:Vec<Quality>,pub default_quality:Option<String>}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]pub(crate) struct Resource{pub resource_id:String,pub valid_for_ms:u32}
#[derive(Clone,Serialize)]#[serde(rename_all="camelCase")]pub(crate) struct SourceIdentity{pub plugin_id:String,pub instance_id:String,pub revision:String,pub module_id:String,pub service_id:String,pub track_id:String,pub quality_id:String}

#[derive(Clone,Serialize,Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]pub(crate) struct PlaybackQuality{pub actual_quality:String,pub options:Vec<Quality>}
