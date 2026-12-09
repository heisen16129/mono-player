use super::time::MediaSeconds;
#[derive(Debug,Clone,serde::Deserialize,serde::Serialize)]
#[serde(untagged)]
pub(crate) enum Action {Command(Command),Seek(Seek)}
#[derive(Debug,Clone,serde::Deserialize,serde::Serialize)]
#[serde(rename_all="kebab-case")]
pub(crate) enum Command {Previous,TogglePlay,Next}
#[derive(Debug,Clone,serde::Deserialize,serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Seek {#[serde(rename="type")] pub kind:SeekKind,pub time:MediaSeconds}
#[derive(Debug,Clone,serde::Deserialize,serde::Serialize)]
#[serde(rename_all="lowercase")]
pub(crate) enum SeekKind {Seek}
