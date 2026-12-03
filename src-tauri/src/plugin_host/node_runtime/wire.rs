use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::gateway::Binding};
use serde_json::{json,Value};
pub(crate) use crate::plugin_host::remote::contract::{Contract,methods};

pub(crate) fn invalid()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Node runtime protocol failed")}
pub(crate) struct Identity{pub binding:Binding,pub module_id:String,pub nonce:String}
impl Identity{
 pub(crate) fn frame(&self,kind:&str)->Value{json!({"apiVersion":3,"type":kind,"pluginId":self.binding.plugin_id,"instanceId":self.binding.instance_id,"revision":self.binding.revision,"moduleId":self.module_id,"nonce":self.nonce})}
}
pub(crate) fn encode(value:&Value)->Result<Vec<u8>>{let mut bytes=serde_json::to_vec(value).map_err(|_|invalid())?;bytes.push(b'\n');Ok(bytes)}
#[derive(Clone, Copy)]
pub(crate) enum Expected<'a>{Prepared,Ready(&'a str),Response(&'a str)}
pub(crate) fn host_request(bytes:&[u8],identity:&Identity)->Result<Option<crate::models::plugin_host::Request>>{
 let value:Value=serde_json::from_slice(bytes).map_err(|_|invalid())?;
 if value["type"]!="host.request"{return Ok(None);}
 let object=value.as_object().ok_or_else(invalid)?;if object.len()!=10{return Err(invalid());}
 for (key,expected) in identity.frame("host.request").as_object().unwrap(){if object.get(key)!=Some(expected){return Err(invalid());}}
 let id=value["requestId"].as_str().ok_or_else(invalid)?;let method=value["method"].as_str().ok_or_else(invalid)?;
 if id.is_empty() || id.len()>128 || !id.bytes().all(|byte|byte.is_ascii_alphanumeric() || matches!(byte,b'_'|b'-')) || method.is_empty() || method.len()>128 || !method.as_bytes()[0].is_ascii_lowercase() || !method.bytes().all(|byte|byte.is_ascii_alphanumeric() || byte==b'.'){return Err(invalid());}
 let params=object.get("params").ok_or_else(invalid)?.clone();Ok(Some(crate::models::plugin_host::Request{api_version:2,request_id:id.into(),method:method.into(),params}))
}
pub(crate) fn decode(bytes:&[u8],identity:&Identity,expected:Expected<'_>)->Result<Value>{
 let value:Value=serde_json::from_slice(bytes).map_err(|_|invalid())?;let object=value.as_object().ok_or_else(invalid)?;
 if value["type"]=="fatal"{
  let code=value["code"].as_str().unwrap_or("");if value["apiVersion"]==3 && object.len()==4 && value["message"].is_string() && ["IDENTITY","FRAME","MODULE","ENTRY","ACTIVATION","METHOD","INCOMPLETE_FRAME","RUNTIME_FAILED"].contains(&code){return Err(HostError::new(ErrorCode::ServiceUnavailable,format!("Node runtime ({code}): {}",value["message"].as_str().unwrap())));}return Err(invalid());
 }
 let (kind,request_id)=match expected{Expected::Prepared=>("prepared",None),Expected::Ready(id)=>("ready",Some(id)),Expected::Response(id)=>("response",Some(id))};
 let expected=identity.frame(kind);for (key,expected) in expected.as_object().unwrap(){if object.get(key)!=Some(expected){return Err(invalid());}}
 let mut allowed=vec!["apiVersion","type","pluginId","instanceId","revision","moduleId","nonce"];
 if kind=="ready"{allowed.extend(["requestId","services"]);}else if kind=="response"{allowed.extend(["requestId","ok","data","code","message"]);}
 if object.keys().any(|key|!allowed.contains(&key.as_str())){return Err(invalid());}
 if let Some(request_id)=request_id{if value["requestId"].as_str()!=Some(request_id){return Err(invalid());}}
 if kind=="response"{match value["ok"].as_bool(){Some(true) if object.contains_key("data") && !object.contains_key("code") && !object.contains_key("message")=>(),Some(false) if value["code"].as_str().is_some_and(|code|["SERVICE_FAILED","CANCELLED","PERMISSION_DENIED","INVALID_ARGUMENT","NOT_FOUND","SERVICE_UNAVAILABLE"].contains(&code)) && !object.contains_key("data") && value["message"].is_string()=>(),_=>return Err(invalid())}}
 if kind=="ready" && !value["services"].is_array(){return Err(invalid());}Ok(value)
}


