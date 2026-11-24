use super::schema::Schema;
use crate::models::plugin_host::{HostError,Result,lyrics_provider::Bundle};
use serde_json::Value;

pub(crate) fn methods()->Value{serde_json::from_str(include_str!("../../../../packages/plugin-contracts/schemas/lyrics-provider.json")).expect("compiled lyrics provider schema")}

pub(crate) fn matches_methods(value: &Value) -> bool {
 let mut schema = methods();
 if *value == schema { return true; }
 schema["resolve"]["output"]["type"] = Value::String("object".into());
 *value == schema
}

pub(crate) fn method_policy()->std::collections::BTreeMap<String,Vec<String>>{std::collections::BTreeMap::from([("search".into(),vec!["source.use".into()]),("resolve".into(),vec!["source.use".into(),"source.lyrics.read".into()])])}

fn invalid()->HostError{HostError::invalid("Invalid lyrics provider value")}
pub(crate) fn validate(method:&str,value:&Value,output:bool)->Result<()>{
 if method=="search"{return super::music::validate(method,value,output);}
 let methods=methods();let schema=methods.get(method).and_then(|method|method.get(if output{"output"}else{"input"})).and_then(Schema::parse).ok_or_else(invalid)?;if !schema.accepts(value){return Err(invalid());}
 if !output{if value["trackId"].as_str().is_none_or(|id|id.len()>256 || id.chars().any(char::is_control)){return Err(invalid());}return Ok(());}
 if value.is_null(){return Ok(());}
 let bundle:Bundle=serde_json::from_value(value.clone()).map_err(|_|invalid())?;let mut formats=std::collections::HashSet::new();
 for variant in &bundle.lyrics{if !variant.format.as_bytes().first().is_some_and(u8::is_ascii_lowercase) || !variant.format.bytes().all(|byte|byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte==b'-') || !formats.insert(&variant.format) || variant.content.trim().is_empty() || variant.content.chars().any(|character|character.is_control() && !matches!(character,'\n'|'\r'|'\t')){return Err(invalid());}}
 if bundle.default_format.as_ref().is_some_and(|format|!formats.contains(format)) || serde_json::to_vec(value).map_err(|_|invalid())?.len()>48*1024{return Err(invalid());}Ok(())
}
pub(crate) fn validate_response(method:&str,value:&Value,limit:Option<u64>)->Result<()>{if method=="search"{super::music::validate_response(method,value,limit)}else{validate(method,value,true)}}

