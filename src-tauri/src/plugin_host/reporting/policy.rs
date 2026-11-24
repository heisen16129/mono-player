use super::{Kind,config::Config};
use crate::models::plugin_host::{HostError,Result};
use serde_json::{json,Value,Map};
use std::{collections::{BTreeMap,BTreeSet},sync::OnceLock};
type Definitions=BTreeMap<String,BTreeMap<String,BTreeMap<String,String>>>;
pub(super) struct Policy {kind:Kind,events:Definitions,attributes:BTreeSet<String>,minimum:u8}
fn invalid()->HostError{HostError::invalid("Record is not allowed by its reporting policy")}
fn key(value:&str)->bool{!value.is_empty()&&value.len()<=128&&value.bytes().all(|byte|byte.is_ascii_alphanumeric()||matches!(byte,b'.'|b'-'|b'_'))}
fn sensitive(value:&str)->bool{let key=value.to_ascii_lowercase().replace(['.','-','_'],"");["password","token","authorization","secret","apikey","path","content","prompt","hostname","username"].iter().any(|part|key.contains(part))}
fn level(value:&str)->Option<u8>{match value{"debug"=>Some(0),"info"=>Some(1),"warn"=>Some(2),"error"=>Some(3),_=>None}}
pub(super) fn clean(value:&str)->String{
    static SECRET:OnceLock<regex::Regex>=OnceLock::new();static PATH:OnceLock<regex::Regex>=OnceLock::new();static BEARER:OnceLock<regex::Regex>=OnceLock::new();
    let text:String=value.chars().map(|value|if value.is_control(){' '}else{value}).collect();
    let text=SECRET.get_or_init(||regex::Regex::new(r"(?i)\b(authorization|api[_-]?key|password|token)\s*[:=]\s*\S+").unwrap()).replace_all(&text,"$1=[REDACTED]");
    let text=BEARER.get_or_init(||regex::Regex::new(r"(?i)\bbearer\s+\S+").unwrap()).replace_all(&text,"Bearer [REDACTED]");
    PATH.get_or_init(||regex::Regex::new(r#"(?i)(?:[a-z]:[\\/]|/(?:home|users|tmp|var|etc)/)[^\s"']+"#).unwrap()).replace_all(&text,"[PATH]").into_owned()
}
impl Policy {
    pub fn new(kind:Kind,config:&Config)->Result<Self>{
        let events:Definitions=if kind==Kind::Event{serde_json::from_str(&config.event_schemas_json).map_err(|_|invalid())?}else{BTreeMap::new()};
        let attributes:BTreeSet<String>=serde_json::from_str::<Vec<String>>(&config.allowed_attributes_json).map_err(|_|invalid())?.into_iter().collect();
        if events.len()>128 || attributes.len()>32 || attributes.iter().any(|name|!key(name)||sensitive(name)){return Err(invalid());}
        for(plugin,definitions)in &events{if !key(plugin)||definitions.len()>128{return Err(invalid());}for(name,fields)in definitions{if !key(name)||fields.len()>32||fields.iter().any(|(key_name,value)|!key(key_name)||sensitive(key_name)||!matches!(value.as_str(),"string"|"number"|"boolean"|"null")){return Err(invalid());}}}
        Ok(Self{kind,events,attributes,minimum:level(&config.minimum_severity).ok_or_else(invalid)?})
    }
    pub fn prepare(&self,input:Value,source:&Value)->Result<Option<Value>>{
        let object=input.as_object().ok_or_else(invalid)?;
        let expected=if self.kind==Kind::Event{vec!["name","attributes"]}else{vec!["severity","message","attributes"]};
        if object.len()!=expected.len() || object.keys().any(|key|!expected.contains(&key.as_str())){return Err(invalid());}
        let attrs=input["attributes"].as_object().ok_or_else(invalid)?;if attrs.len()>32{return Err(invalid());}
        let fields=if self.kind==Kind::Event{let name=input["name"].as_str().filter(|name|key(name)).ok_or_else(invalid)?;Some(self.events.get(source["pluginId"].as_str().ok_or_else(invalid)?).and_then(|events|events.get(name)).ok_or_else(invalid)?)}else{None};
        let mut attributes=Map::new();
        for(name,value)in attrs{
            if !key(name)||sensitive(name){return Err(invalid());}
            let actual=if value.is_null(){"null"}else if value.is_boolean(){"boolean"}else if value.as_f64().is_some_and(|value|value.is_finite()&&value.abs()<=9_007_199_254_740_991.0){"number"}else if value.as_str().is_some_and(|value|value.len()<=4096){"string"}else{return Err(invalid());};
            if let Some(fields)=fields{if fields.get(name).map(String::as_str)!=Some(actual){return Err(invalid());}}else if !self.attributes.contains(name){return Err(invalid());}
            attributes.insert(name.clone(),if let Some(text)=value.as_str(){Value::String(clean(text))}else{value.clone()});
        }
        let mut record=json!({"schemaVersion":1,"recordId":uuid::Uuid::new_v4().to_string(),"timestamp":chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis,true),"kind":if self.kind==Kind::Event{"event"}else{"log"},"source":source,"appVersion":env!("CARGO_PKG_VERSION"),"attributes":attributes});
        if self.kind==Kind::Event{record["name"]=input["name"].clone();}else{
            let severity=input["severity"].as_str().ok_or_else(invalid)?;let severity_number=level(severity).ok_or_else(invalid)?;
            let message=input["message"].as_str().filter(|message|message.len()<=8192).ok_or_else(invalid)?;
            if severity_number<self.minimum{return Ok(None);}record["severity"]=json!(severity);record["message"]=json!(clean(message));
        }
        if serde_json::to_vec(&record).map_err(|_|invalid())?.len()>16384{return Err(HostError::invalid("Record exceeds 16 KiB"));}Ok(Some(record))
    }
}
