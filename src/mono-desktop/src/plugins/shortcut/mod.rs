//! Desktop owns binding storage, shortcut metadata, and shortcut dispatch.
//! Host knows only about generic Remote method contributions and authorization.
mod gesture;
mod global;
pub(crate) fn shutdown(){global::shutdown();}
mod metadata;
use super::{Method,Service};
use crate::wire_types::{ErrorCode,HostError,Result};
use mono_ipc_protocol::remote_schema::Schema;
use serde_json::{json,Value};
#[derive(serde::Serialize,serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Configuration { enabled:bool, bindings:Vec<Value> }
impl Default for Configuration { fn default()->Self{Self{enabled:true,bindings:Vec::new()}} }
use std::{collections::BTreeMap,path::PathBuf,sync::Mutex};
use tauri::{AppHandle,Manager};
const ID:&str="mono.shortcut-desktop-service";
const ACTIONS:&str="mono.plugin-actions-host-service";
static STORAGE:Mutex<()>=Mutex::new(());
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Shortcut action unavailable")}
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Shortcut operation is not authorized")}
fn io(e:impl ToString)->HostError{HostError::new(ErrorCode::Internal,e.to_string())}
fn valid_name(v:&str)->bool{!v.is_empty()&&v.len()<=128&&v.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'-'|b'_'))}
fn name<'a>(v:&'a Value,k:&str)->Result<&'a str>{v[k].as_str().filter(|v|valid_name(v)).ok_or_else(||HostError::invalid("Invalid shortcut identifier"))}
fn root(app:&AppHandle)->Result<PathBuf>{crate::paths::discover().map(Ok).unwrap_or_else(||app.path().app_data_dir().map_err(io))}
fn path(app:&AppHandle)->Result<PathBuf>{Ok(root(app)?.join("desktop-shortcuts.json"))}
fn read_json(p:&std::path::Path)->Result<Option<Value>>{
 match std::fs::read(p){Ok(bytes)=>{if bytes.len()>2*1024*1024{return Err(io("Shortcut configuration is too large"));}Ok(Some(serde_json::from_slice(&bytes).map_err(io)?))},Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(None),Err(e)=>Err(io(e))}
}
fn write(app:&AppHandle,config:&Configuration)->Result<()> {
 let file=path(app)?;let parent=file.parent().ok_or_else(unavailable)?;std::fs::create_dir_all(parent).map_err(io)?;
 let tmp=parent.join(format!("desktop-shortcuts-{}.tmp",uuid::Uuid::new_v4()));let data=serde_json::to_vec(config).map_err(io)?;
 if data.len()>2*1024*1024{return Err(HostError::invalid("Shortcut configuration is too large"));}
 let result=(||->Result<()>{use std::io::Write;let mut out=std::fs::OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(io)?;out.write_all(&data).map_err(io)?;out.sync_all().map_err(io)?;drop(out);std::fs::rename(&tmp,&file).map_err(io)})();
 if result.is_err(){let _=std::fs::remove_file(&tmp);}result
}
fn read(app:&AppHandle)->Result<Configuration>{
 if let Some(value)=read_json(&path(app)?)?{
  if !value.is_object(){return Err(HostError::invalid("Desktop shortcut configuration must be an object with enabled and bindings"));}
  return serde_json::from_value(value).map_err(io);
 }
 let config=Configuration::default();write(app,&config)?;Ok(config)
}
/// Create Desktop preferences only after the Host has prepared the data root.
pub(crate) fn initialize(app:&AppHandle)->Result<()> {let _guard=STORAGE.lock().map_err(|_|unavailable())?;read(app).map(|_|())}
fn request(app:&AppHandle,method:&str,mut params:Value)->Result<Value>{params["extension"]=json!(metadata::EXTENSION);crate::ipc::provider_request(app,ID,ACTIONS,method,params)}
#[derive(Clone)]struct Action{descriptor:Value,schema:Schema}
type Catalog=BTreeMap<(String,String),Action>;
fn catalog(app:&AppHandle)->Result<Catalog>{
 let entries=request(app,"listMethodContributions",json!({}))?;let mut actions=Catalog::new();
 for d in entries.as_array().ok_or_else(unavailable)?{
  let Some(shortcut)=d["id"].as_str().and_then(|id|metadata::descriptor(id,&d["metadata"])) else{continue;};
  let key=(name(d,"pluginId")?.into(),name(&shortcut,"id")?.into());let Some(schema)=Schema::parse(&d["input"])else{continue;};
  let descriptor=json!({"pluginId":d["pluginId"],"pluginName":d["pluginName"],"serviceId":d["serviceId"],"method":d["method"],"input":d["input"],"shortcut":shortcut});
  actions.insert(key,Action{descriptor,schema});
 }
 Ok(actions)
}
fn authorize(consumer:&str)->Result<()>{if consumer=="mono.shortcuts"{Ok(())}else{Err(denied())}}
fn list_actions(app:&AppHandle,c:&str,_:Value)->Result<Value>{authorize(c)?;Ok(json!(catalog(app)?.into_values().map(|action|{
 let mut d=action.descriptor;let input=&d["input"];if input["type"]=="object"&&input["additionalProperties"]==false&&input["properties"].as_object().is_none_or(|p|p.is_empty()){d.as_object_mut().unwrap().remove("input");}d
 }).collect::<Vec<_>>()))}
fn list_bindings(app:&AppHandle,c:&str,_:Value)->Result<Value>{authorize(c)?;let _guard=STORAGE.lock().map_err(|_|unavailable())?;Ok(json!(read(app)?.bindings))}
fn sync_global(app:&AppHandle,c:&str,p:Value)->Result<Value>{authorize(c)?;let config={let _guard=STORAGE.lock().map_err(|_|unavailable())?;read(app)?};global::sync(app,config.bindings,config.enabled&&p["enabled"]==true).map_err(Into::into)}
fn remove_binding(app:&AppHandle,c:&str,p:Value)->Result<Value>{authorize(c)?;let id=name(&p,"bindingId")?;let _guard=STORAGE.lock().map_err(|_|unavailable())?;let mut config=read(app)?;config.bindings.retain(|item|item["id"]!=id);write(app,&config)?;Ok(json!(config.bindings))}
fn save_binding(app:&AppHandle,c:&str,p:Value)->Result<Value>{update_bindings(app,c,json!({"add":[p],"remove":[]}))}
fn update_bindings(app:&AppHandle,c:&str,p:Value)->Result<Value>{
 authorize(c)?;let catalog=catalog(app)?;let add=p["add"].as_array().ok_or_else(||HostError::invalid("Missing bindings"))?;let remove=p["remove"].as_array().ok_or_else(||HostError::invalid("Missing binding IDs"))?;let mut additions=Vec::new();
 for b in add{
  let key=(name(b,"pluginId")?.to_owned(),name(b,"actionId")?.to_owned());let action=catalog.get(&key).ok_or_else(unavailable)?;let args=b.get("params").ok_or_else(||HostError::invalid("Missing shortcut parameters"))?;
  if !action.schema.accepts(args){return Err(HostError::invalid("Shortcut parameters do not match method schema"));}
  let shortcut=b["shortcut"].as_str().map(str::trim).filter(|s|!s.is_empty()&&s.len()<=128&&!s.chars().any(char::is_control)).ok_or_else(||HostError::invalid("Invalid shortcut"))?;
  let trigger=b["trigger"].as_str().unwrap_or("keyboard");let mut mouse_parts=shortcut.rsplit('+');let valid_mouse=matches!(mouse_parts.next(),Some("middle"|"back"|"forward"))&&mouse_parts.all(|s|matches!(s,"Ctrl"|"Alt"|"Shift"|"Meta"));
  if !matches!(trigger,"keyboard"|"double"|"hold"|"mouse")||(trigger=="mouse"&&!valid_mouse){return Err(HostError::invalid("Invalid shortcut trigger"));}
  let global=b["global"]==true;
  if global {global::validate(shortcut,trigger).map_err(HostError::invalid)?;}
  additions.push(json!({"id":uuid::Uuid::new_v4().to_string(),"shortcut":shortcut,"pluginId":key.0,"actionId":key.1,"serviceId":action.descriptor["serviceId"],"method":action.descriptor["method"],"params":args,"trigger":trigger,"panelKey":b["panelKey"],"enabled":b["enabled"].as_bool().unwrap_or(true),"repeatWhileHeld":trigger=="hold"&&b["repeatWhileHeld"]==true,"global":global}));
 }
 let _guard=STORAGE.lock().map_err(|_|unavailable())?;let mut config=read(app)?;let list=&mut config.bindings;list.retain(|b|!remove.contains(&b["id"]));
 for a in additions{let shortcut=a["shortcut"].as_str().unwrap_or_default();let normalized=shortcut.to_lowercase();let trigger=a["trigger"].as_str().unwrap_or("keyboard");if list.iter().any(|b|b["trigger"].as_str().unwrap_or("keyboard")==trigger&&b["shortcut"].as_str().is_some_and(|s|s.to_lowercase()==normalized)){return Err(HostError::new(ErrorCode::Conflict,format!("Shortcut already assigned: {shortcut}")));}list.push(a);}
 write(app,&config)?;Ok(json!(config.bindings))
}
fn invoke_binding(app:&AppHandle,c:&str,p:Value)->Result<Value>{
 authorize(c)?;let id=name(&p,"bindingId")?;let b={let _guard=STORAGE.lock().map_err(|_|unavailable())?;let config=read(app)?;if !config.enabled{return Err(denied());}config.bindings.into_iter().find(|b|b["id"]==id&&b["enabled"]!=false).ok_or_else(unavailable)?};let catalog=catalog(app)?;
 let key=if b["actionId"].is_null(){catalog.iter().find(|(_,a)|a.descriptor["serviceId"]==b["serviceId"]&&a.descriptor["method"]==b["method"]).map(|(k,_)|k.clone()).ok_or_else(unavailable)?}else{(name(&b,"pluginId")?.into(),name(&b,"actionId")?.into())};
 let action=catalog.get(&key).ok_or_else(unavailable)?;let empty=json!({});let args=b.get("params").ok_or_else(||HostError::invalid("Missing shortcut parameters"))?;let args=if b["actionId"].is_null()&&args.as_array().is_some_and(Vec::is_empty){&empty}else{args};
 if !action.schema.accepts(args){return Err(HostError::invalid("Shortcut parameters do not match method schema"));}
 request(app,"invokeMethodContribution",json!({"pluginId":key.0,"id":key.1,"params":args}))
}
fn get_enabled(app:&AppHandle,c:&str,_:Value)->Result<Value>{authorize(c)?;let _guard=STORAGE.lock().map_err(|_|unavailable())?;Ok(json!(read(app)?.enabled))}
fn set_enabled(app:&AppHandle,c:&str,p:Value)->Result<Value>{authorize(c)?;let enabled=p["enabled"].as_bool().ok_or_else(||HostError::invalid("Missing shortcut enabled flag"))?;{let _guard=STORAGE.lock().map_err(|_|unavailable())?;let mut config=read(app)?;config.enabled=enabled;write(app,&config)?;}if !enabled{global::shutdown();}Ok(json!(enabled))}
pub(super) fn register()->Result<Service>{let methods:[(&str,Method);9]=[("getEnabled",get_enabled),("setEnabled",set_enabled),("listActions",list_actions),("listBindings",list_bindings),("syncGlobalBindings",sync_global),("saveBinding",save_binding),("updateBindings",update_bindings),("removeBinding",remove_binding),("invokeBinding",invoke_binding)];Service::new(include_bytes!("package.json"),include_bytes!("remote.json"),methods.into_iter().collect())}
