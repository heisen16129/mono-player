//! Deserialize into bounded JSON data before expanding YAML aliases into entry models.
use serde::de::{self, DeserializeSeed, MapAccess, SeqAccess, Visitor};
use serde_json::{Map, Number, Value};
use std::fmt;

struct Data<'a> { depth: usize, remaining: &'a mut usize }
impl<'de> DeserializeSeed<'de> for Data<'_> {
    type Value = Value;
    fn deserialize<D: de::Deserializer<'de>>(self, deserializer: D) -> Result<Value,D::Error> {
        if self.depth > 16 || *self.remaining == 0 { return Err(de::Error::custom("YAML nesting or data limit exceeded")); }
        *self.remaining -= 1;
        deserializer.deserialize_any(self)
    }
}
impl<'de> Visitor<'de> for Data<'_> {
    type Value = Value;
    fn expecting(&self,f:&mut fmt::Formatter)->fmt::Result { f.write_str("bounded JSON data without YAML tags or expressions") }
    fn visit_unit<E:de::Error>(self)->Result<Value,E> { Ok(Value::Null) }
    fn visit_none<E:de::Error>(self)->Result<Value,E> { Ok(Value::Null) }
    fn visit_bool<E:de::Error>(self,value:bool)->Result<Value,E> { Ok(Value::Bool(value)) }
    fn visit_i64<E:de::Error>(self,value:i64)->Result<Value,E> { Ok(Value::Number(value.into())) }
    fn visit_u64<E:de::Error>(self,value:u64)->Result<Value,E> { Ok(Value::Number(value.into())) }
    fn visit_f64<E:de::Error>(self,value:f64)->Result<Value,E> { Number::from_f64(value).map(Value::Number).ok_or_else(||E::custom("Non-finite YAML numbers are not supported")) }
    fn visit_str<E:de::Error>(self,value:&str)->Result<Value,E> { Ok(Value::String(value.into())) }
    fn visit_string<E:de::Error>(self,value:String)->Result<Value,E> { Ok(Value::String(value)) }
    fn visit_seq<A:SeqAccess<'de>>(self,mut input:A)->Result<Value,A::Error> {
        let mut values=Vec::new();
        while let Some(value)=input.next_element_seed(Data{depth:self.depth+1,remaining:self.remaining})? { values.push(value); }
        Ok(Value::Array(values))
    }
    fn visit_map<A:MapAccess<'de>>(self,mut input:A)->Result<Value,A::Error> {
        let mut values=Map::new();
        while let Some(key)=input.next_key::<String>()? {
            if values.contains_key(&key) { return Err(de::Error::custom("Duplicate YAML mapping key")); }
            values.insert(key,input.next_value_seed(Data{depth:self.depth+1,remaining:self.remaining})?);
        }
        Ok(Value::Object(values))
    }
}
pub(super) fn parse(text:&str)->Result<Value,serde_yaml::Error> {
    // serde_yaml ignores unknown tags in the !! namespace. Reject tag tokens
    // before deserialization as well; quoted strings and block text remain data.
    if tag_tokens(text) { return Err(<serde_yaml::Error as de::Error>::custom("YAML tags and expressions are not supported")); }
    Data{depth:0,remaining:&mut 10000}.deserialize(serde_yaml::Deserializer::from_str(text))
}

fn tag_tokens(text:&str)->bool {
    let mut quote=None;let mut block=None;
    for line in text.lines() {
        let indent=line.chars().take_while(|c|*c==' ').count();
        if let Some(parent)=block {
            if line.trim().is_empty() || indent>parent { continue; }
            block=None;
        }
        if quote.is_none() && line.trim_start().starts_with('%') { return true; }
        let mut chars=line.chars().peekable();let mut boundary=true;
        while let Some(character)=chars.next() {
            match quote {
                Some('"') => { if character=='\\' { chars.next(); } else if character=='"' {quote=None;} },
                Some('\'') => { if character=='\'' { if chars.peek()==Some(&'\'') {chars.next();} else {quote=None;} } },
                _ => {
                    if character=='#' && boundary { break; }
                    if boundary && (character=='\'' || character=='"') {quote=Some(character);}
                    if boundary && character=='!' && chars.peek().is_some_and(|next|!next.is_whitespace()) {return true;}
                    if boundary && (character=='|' || character=='>') {block=Some(indent);}
                }
            }
            boundary=character.is_whitespace() || "[{,:-".contains(character);
        }
    }
    false
}
