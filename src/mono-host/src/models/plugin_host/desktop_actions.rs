use super::time::MediaSeconds;
#[derive(Debug,Clone,serde::Deserialize,serde::Serialize)]
#[serde(rename_all="kebab-case")]
pub enum Command {Previous,TogglePlay,Next}
#[derive(Debug,Clone,serde::Deserialize,serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct Seek {#[serde(rename="type")] pub kind:SeekKind,pub time:MediaSeconds}
#[derive(Debug,Clone,serde::Deserialize,serde::Serialize)]
#[serde(rename_all="lowercase")]
pub enum SeekKind {Seek}
