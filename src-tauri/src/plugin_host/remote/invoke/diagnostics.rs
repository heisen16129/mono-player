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
  let response=match result{Ok(value)=>json!({"code":1,"message":"操作成功","data":clean(value)}),Err(error)=>json!({"code":error.code.response_code(),"message":clean(&Value::String(error.message.clone())),"data":error.details.as_ref().map(clean)})};
  eprintln!("[plugin-remote] {}",json!({"event":"response","requestId":self.id,"elapsedMs":self.started.elapsed().as_millis(),"result":response}));
 }
}
fn clean(value:&Value)->Value{
 match value{
  Value::Object(fields)=>Value::Object(fields.iter().map(|(key,value)|{
   let field=key.to_ascii_lowercase();
   let value=if matches!(field.as_str(),"key"|"apikey"|"token"|"accesstoken"|"authorization"|"cookie"|"password"|"secret"|"signature"|"sign"|"sig"){json!("[REDACTED]")}
   else if matches!(field.as_str(),"data"|"database64") && value.is_string(){json!({"encodedBytes":value.as_str().unwrap().len()})}
   else if field=="body" {
    match value.as_str().and_then(|body|serde_json::from_str::<Value>(body).ok()){
     Some(body @ (Value::Object(_) | Value::Array(_)))=>json!(clean(&body).to_string()),
     _=>clean(value),
    }
   }
   else{clean(value)};
   (key.clone(),value)
  }).collect()),
  Value::Array(values)=>Value::Array(values.iter().map(clean).collect()),
  Value::String(text)=>{
   if let Some((kind,data))=text.split_once(";base64,"){if kind.starts_with("data:image/"){
    return json!({"imageType":kind.trim_start_matches("data:"),"encodedBytes":data.len()});
   }}
   if let Ok(mut url)=tauri::Url::parse(text){if matches!(url.scheme(),"http"|"https"){
    let _=url.set_username("");let _=url.set_password(None);if url.query().is_some(){url.set_query(Some("REDACTED"));}url.set_fragment(None);return json!(url.as_str());
   }}
   value.clone()
  },
  _=>value.clone(),
 }
}


















