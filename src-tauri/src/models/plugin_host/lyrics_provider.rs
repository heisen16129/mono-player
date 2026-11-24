use serde::Deserialize;
#[derive(Deserialize)]#[serde(deny_unknown_fields)]
pub(crate) struct Variant{pub format:String,pub content:String}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Bundle{pub lyrics:Vec<Variant>,pub default_format:Option<String>}
