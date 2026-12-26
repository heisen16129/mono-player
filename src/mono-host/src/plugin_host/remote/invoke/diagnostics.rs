use super::{Access,HostError,ProviderRuntime,Value};
use serde_json::json;
use std::time::Instant;

pub(super) struct Call{id:String,started:Instant}
impl Call{
 pub(super) fn start(access:&Access,params:&Value)->Option<Self>{
  if access.runtime==ProviderRuntime::Rust{return None;}
  let call=Self{id:uuid::Uuid::new_v4().to_string(),started:Instant::now()};
  eprintln!("[plugin-remote] {}",json!({"event":"request","requestId":call.id,"consumer":access.consumer_binding.plugin_id,"plugin":access.binding.plugin_id,"service":access.service,"method":access.method,"params":clean(params)}));
  Some(call)
 }
 pub(super) fn finish(self,result:&Result<Value,HostError>){
  let response=match result{
   Ok(value)=>json!({"code":1,"message":"操作成功","data":clean(value)}),
   Err(error)=>json!({"code":error.code.response_code(),"message":clean(&Value::String(error.message.clone())),"data":error.details.as_ref().map(clean)}),
  };
  eprintln!("[plugin-remote] {}",json!({"event":"response","requestId":self.id,"elapsedMs":self.started.elapsed().as_millis(),"result":response}));
 }
}
// Never let a plugin-specific payload or a large response dominate the shared
// console. HTTP bodies are opaque transport data, not diagnostic metadata.
fn clean(value:&Value)->Value{let mut budget=128;clean_at(value,0,&mut budget)}
fn clean_at(value:&Value,depth:usize,budget:&mut usize)->Value{
 if depth>=8||*budget==0{return json!("[TRUNCATED]");}*budget-=1;
 match value{
  Value::Object(fields)=>{
   let mut result=serde_json::Map::new();
   for(key,value)in fields.iter().take(32){
    if *budget==0{break;}
    let field=key.to_ascii_lowercase().replace(['-','_'],"");
    let value=if matches!(field.as_str(),"key"|"apikey"|"token"|"accesstoken"|"authorization"|"cookie"|"password"|"secret"|"signature"|"sign"|"sig"){json!("[REDACTED]")}
      else if field=="body"{match value{Value::String(body)=>json!({"bodyBytes":body.len()}),Value::Array(values)=>json!({"bodyItems":values.len()}),Value::Object(values)=>json!({"bodyFields":values.len()}),Value::Null=>Value::Null,_=>json!("[BODY]")}}
      else if matches!(field.as_str(),"data"|"database64")&&value.is_string(){json!({"encodedBytes":value.as_str().unwrap().len()})}
      else{clean_at(value,depth+1,budget)};
    result.insert(key.clone(),value);
   }
   if result.len()<fields.len(){result.insert("_omittedFields".into(),json!(fields.len()-result.len()));}
   Value::Object(result)
  },
  Value::Array(values)=>{let mut result=Vec::new();for item in values.iter().take(8){if *budget==0{break;}result.push(clean_at(item,depth+1,budget));}if result.len()<values.len(){result.push(json!({"omittedItems":values.len()-result.len()}));}Value::Array(result)},
  Value::String(text)=>{
   if let Some((kind,data))=text.split_once(";base64,"){if kind.starts_with("data:image/"){return json!({"imageType":kind.trim_start_matches("data:"),"encodedBytes":data.len()});}}
   if let Ok(mut url)=url::Url::parse(text){if matches!(url.scheme(),"http"|"https"){
    let _=url.set_username("");let _=url.set_password(None);if url.query().is_some(){url.set_query(Some("REDACTED"));}url.set_fragment(None);return shortened(url.as_str());
   }}shortened(text)
  },
  _=>value.clone()
 }
}
fn shortened(text:&str)->Value{
 if text.len()<=512{return json!(text);}
 let mut end=512;while !text.is_char_boundary(end){end-=1;}json!({"preview":&text[..end],"omittedBytes":text.len()-end})
}
#[cfg(test)]mod tests{use super::*;#[test]fn log_redaction_and_limits_apply_to_every_plugin(){
 let body="[{\"song\":\"fixture\"}]";let value=json!({"status":200,"body":body,"access_token":"secret-fixture","tracks":vec![0;100],"url":"https://user:pass@example.invalid/path?token=secret#fragment","long":"x".repeat(900)});
 let result=clean(&value);assert_eq!(result["body"]["bodyBytes"],body.len());assert_eq!(result["access_token"],"[REDACTED]");assert_eq!(result["tracks"][8]["omittedItems"],92);assert_eq!(result["long"]["omittedBytes"],388);assert!(!result.to_string().contains("secret-fixture"));assert!(!result.to_string().contains("user:pass"));assert!(!result.to_string().contains("song"));
}}
