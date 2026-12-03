use super::{time::MediaSeconds,HostError,Result};
use serde::{Deserialize,Serialize};
#[derive(Debug,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Track {pub id:i64,pub path:String,pub title:String,pub artist:Option<Vec<String>>,pub album:Option<String>,pub duration:Option<MediaSeconds>,pub artwork:Option<String>}
#[derive(Debug,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Content {pub track:Option<Track>,pub lyric_content:Option<String>,pub lyric_format:Option<String>,pub lyric_color:String,#[serde(default)]pub lyric_glow_color:Option<String>}
impl Content {
 pub(crate) fn validate(&self)->Result<()> {
  if self.lyric_content.as_ref().is_some_and(|value|value.len()>4*1024*1024) || self.lyric_format.as_ref().is_some_and(|value|value.len()>32) || self.lyric_color.len()>256 {return Err(HostError::invalid("Desktop presentation exceeds content limits"));}
  if let Some(track)=&self.track {if serde_json::to_vec(track).map_err(|_|HostError::invalid("Invalid desktop track"))?.len()>64*1024{return Err(HostError::invalid("Desktop track exceeds size limit"));}}
  Ok(())
 }
}
#[derive(Debug,Clone,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Clock {pub version:String,pub sequence:u64,pub current_time:MediaSeconds,pub is_playing:bool}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Read {pub after_version:Option<String>}
