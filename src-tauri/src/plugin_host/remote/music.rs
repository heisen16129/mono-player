use super::schema::Schema;
use crate::models::plugin_host::{HostError,Result,music_provider::{SearchPage,Qualities}};
use serde_json::Value;
pub(crate) fn methods()->Value{serde_json::from_str(include_str!("../../../../packages/plugin-contracts/schemas/music-provider.json")).expect("compiled music provider schema")}
pub(crate) fn method_policy()->std::collections::BTreeMap<String,Vec<String>>{["search","qualities","resolve"].into_iter().map(|method|(method.into(),vec!["source.use".into()])).collect()}
fn text(value:&str,max:usize)->bool{value.len()<=max && !value.chars().any(char::is_control)}
fn invalid()->HostError{HostError::invalid("Invalid music provider value")}
pub(crate) fn validate(method:&str,value:&Value,output:bool)->Result<()>{
 let methods=methods();let schema=methods.get(method).and_then(|method|method.get(if output{"output"}else{"input"})).and_then(Schema::parse).ok_or_else(invalid)?;if !schema.accepts(value){return Err(invalid());}
 if !output{for (key,max) in [("keyword",256),("cursor",512),("trackId",256),("qualityId",256),("resourceId",128)]{if value[key].as_str().is_some_and(|value|!text(value,max) || (key=="keyword" && value.trim().is_empty())){return Err(invalid());}}if value["resourceId"].as_str().is_some_and(|id|!id.bytes().all(|value|value.is_ascii_alphanumeric() || b"._-".contains(&value))){return Err(invalid());}return Ok(());}match method{
  "search"=>{let page:SearchPage=serde_json::from_value(value.clone()).map_err(|_|invalid())?;if page.next_cursor.as_ref().is_some_and(|value|!text(value,512)){return Err(invalid());}for track in page.tracks{if let Some(artwork)=&track.artwork{let url=tauri::Url::parse(artwork).map_err(|_|invalid())?;if artwork.len()>4096 || artwork.chars().any(char::is_control) || !matches!(url.scheme(),"https"|"http") || url.host_str().is_none() || !url.username().is_empty() || url.password().is_some(){return Err(invalid());}}if !text(&track.id,256) || track.title.chars().any(char::is_control) || track.album.chars().any(char::is_control) || track.artists.iter().any(|value|value.chars().any(char::is_control)){return Err(invalid());}}},
  "qualities"=>{let value:Qualities=serde_json::from_value(value.clone()).map_err(|_|invalid())?;let mut ids=std::collections::HashSet::new();if value.options.iter().any(|quality|!text(&quality.id,256) || !text(&quality.name,256) || !ids.insert(&quality.id)) || value.default_quality.as_ref().is_some_and(|id|!value.options.iter().any(|quality|quality.id==*id && quality.available)){return Err(invalid());}},
  "resolve"=>{let quality:crate::models::plugin_host::music_provider::PlaybackQuality=serde_json::from_value(value["quality"].clone()).map_err(|_|invalid())?;let mut ids=std::collections::HashSet::new();if quality.options.iter().any(|option|!ids.insert(&option.id)) || !quality.options.iter().any(|option|option.id==quality.actual_quality && option.available){return Err(invalid());}let raw=value["url"].as_str().ok_or_else(invalid)?;let url=tauri::Url::parse(raw).map_err(|_|invalid())?;if raw.chars().any(char::is_control)||!matches!(url.scheme(),"http"|"https")||url.host_str().is_none()||!url.username().is_empty()||url.password().is_some(){return Err(invalid());}},
  _=>return Err(invalid()),
 }Ok(())
}
pub(crate) fn validate_response(method:&str,value:&Value,limit:Option<u64>)->Result<()>{validate(method,value,true)?;let items=match method{"readResource"=>value["bytes"].as_array(),"search"=>value["tracks"].as_array(),_=>None};if items.is_some_and(|items|limit.is_none_or(|limit|items.len() as u64>limit)){return Err(invalid());}Ok(())}

