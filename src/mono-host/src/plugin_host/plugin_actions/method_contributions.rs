//! Generic method-contribution directory. Consumers select the extension and
//! interpret its metadata. Host only authenticates declarations and Remote calls.
use crate::models::plugin_host::{ErrorCode,HostError,Result,Runtime,remote::ProviderRuntime};
use super::{CoreState,Binding};
use crate::plugin_host::remote::{access::Access,native::CallContext,schema::Schema};
use serde_json::{Value,json};
use std::{collections::BTreeMap,sync::Mutex};

#[derive(Clone)]
struct Entry{owner:Binding,module:String,descriptor:Value,lease:Option<Access>}
#[derive(Default)]
pub(super) struct Directory{client:Mutex<BTreeMap<(String,String,String),Entry>>}
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Method contribution is not authorized")}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Method contribution unavailable")}
fn name<'a>(v:&'a Value,key:&str)->Result<&'a str>{v[key].as_str().filter(|v|crate::plugin_host::manifest::valid_name(v)).ok_or_else(||HostError::invalid("Invalid contribution identifier"))}
fn target(v:&Value)->Result<&str>{v["method"].as_str().filter(|v|v.len()<=64&&v.as_bytes().first().is_some_and(u8::is_ascii_lowercase)&&v.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))&&!matches!(*v,"constructor"|"prototype"|"then"|"toJSON")).ok_or_else(||HostError::invalid("Invalid contribution method"))}
impl Directory{
 fn register(&self,state:&CoreState,method:&str,p:&Value,ctx:&CallContext<'_>,extension:&str)->Result<Value>{
  let owner=&ctx.access.consumer_binding;let id=name(p,"id")?;let key=(extension.into(),owner.plugin_id.clone(),id.into());
  let db=state.domains.as_ref().ok_or_else(unavailable)?;
  let life=state.lifecycle.lock().map_err(|_|unavailable())?;
  let instance=life.authorize(&owner.plugin_id,&owner.instance_id,None)?;
  // Client callbacks can only be delivered to the authenticated application
  // window that registered them, never to a browser or secondary window.
  if instance.host_owned||instance.window_id.is_none()||instance.window_id.as_deref()!=life.application_window(){return Err(denied());}
  let package=crate::plugin_host::repository::get(db,&owner.plugin_id)?.ok_or_else(denied)?;
  if package.revision!=owner.revision{return Err(denied());}
  let module=package.manifest.modules.iter().find(|m|m.id==ctx.access.consumer_module&&m.runtime==Runtime::Client).ok_or_else(denied)?;
  let mut entries=self.client.lock().map_err(|_|unavailable())?;
  entries.retain(|_,e|e.lease.as_ref().is_some_and(|l|l.check().is_ok()));
  if method=="unregisterMethodContribution"{
   if entries.get(&key).is_some_and(|e|e.owner.instance_id!=owner.instance_id||e.module!=module.id){return Err(denied());}
   entries.remove(&key);return Ok(Value::Null);
  }
  let service=name(p,"serviceId")?;let method=target(p)?;
  if !module.provides.iter().any(|e|e.service_id==service){return Err(denied());}
  let input=&p["input"];if Schema::parse(input).is_none(){return Err(HostError::invalid("Invalid method contribution input schema"));}
  let metadata=&p["metadata"];if !metadata.is_object()||metadata.to_string().len()>32768{return Err(HostError::invalid("Invalid contribution metadata"));}
  if entries.contains_key(&key)||entries.len()>=1024||entries.values().filter(|e|e.owner.instance_id==owner.instance_id).count()>=128{return Err(HostError::new(ErrorCode::Conflict,"Method contribution is already registered or the registry is full"));}
  ctx.check()?;
  entries.insert(key,Entry{owner:owner.clone(),module:module.id.clone(),lease:Some(ctx.access.clone()),descriptor:json!({"id":id,"metadata":metadata,"pluginId":owner.plugin_id,"pluginName":package.manifest.name,"serviceId":service,"method":method,"input":input,"client":true})});
  Ok(json!({"instanceId":owner.instance_id}))
 }
 fn entries(&self,state:&CoreState,ctx:&CallContext<'_>,extension:&str)->Result<BTreeMap<(String,String),Entry>>{
  let db=state.domains.as_ref().ok_or_else(unavailable)?;
  let life=state.lifecycle.lock().map_err(|_|unavailable())?;
  let caller=&ctx.access.consumer_binding;
  if !life.authorize(&caller.plugin_id,&caller.instance_id,None)?.desktop_owned{return Err(denied());}
  let mut registrations=self.client.lock().map_err(|_|unavailable())?;
  registrations.retain(|_,e|e.lease.as_ref().is_some_and(|l|l.check().is_ok()));
  let mut result:BTreeMap<_,_>=registrations.iter().filter(|((ext,_,_),_)|ext==extension).filter(|(_,entry)|life.instance(&entry.owner.instance_id).is_some_and(|i|i.window_id.as_deref()==life.application_window())).map(|((_,plugin,id),entry)|((plugin.clone(),id.clone()),entry.clone())).collect();drop(registrations);
  let registry=state.remote_services.lock().map_err(|_|unavailable())?;
  for runtime in [ProviderRuntime::Rust,ProviderRuntime::HostJs]{
   for (owner,module,mut d) in registry.extension_entries(extension,runtime){
    let Some(package)=crate::plugin_host::repository::get(db,&owner.plugin_id)? else{continue;};
    let service=name(&d,"serviceId")?;let method=target(&d)?;
    if registry.capture_contribution(db,&life,caller,&ctx.access.consumer_module,&owner,service,method).is_err(){continue;}
    let key=(owner.plugin_id.clone(),name(&d,"id")?.to_owned());
    d["pluginName"]=json!(package.manifest.name);d["client"]=json!(false);
    result.entry(key).or_insert(Entry{owner,module,descriptor:d,lease:None});
   }
  }
  Ok(result)
 }
 pub(super) fn dispatch(&self,state:&CoreState,method:&str,p:&Value,ctx:&CallContext<'_>)->Result<Value>{
  ctx.check()?;let extension=name(p,"extension")?;
  if matches!(method,"registerMethodContribution"|"unregisterMethodContribution"){return self.register(state,method,p,ctx,extension);}
  let mut catalog=self.entries(state,ctx,extension)?;
  if method=="listMethodContributions"{return Ok(json!(catalog.into_values().map(|e|e.descriptor).collect::<Vec<_>>()));}
  let key=(name(p,"pluginId")?.to_owned(),name(p,"id")?.to_owned());let entry=catalog.remove(&key).ok_or_else(unavailable)?;let args=&p["params"];
  if !Schema::parse(&entry.descriptor["input"]).is_some_and(|schema|schema.accepts(args)){return Err(HostError::invalid("Contribution parameters do not match method schema"));}
  if let Some(lease)=entry.lease{lease.check()?;return Ok(json!({"client":{"instanceId":entry.owner.instance_id,"pluginId":entry.owner.plugin_id,"actionId":key.1,"params":args}}));}
  let service=name(&entry.descriptor,"serviceId")?;let target=target(&entry.descriptor)?;
  let access={let life=state.lifecycle.lock().map_err(|_|unavailable())?;let registry=state.remote_services.lock().map_err(|_|unavailable())?;
   let (_,contributions)=registry.method_contributions(&entry.owner,&entry.module,service,target,extension)?;
   if !contributions.iter().any(|e|e.id==key.1){return Err(denied());}
   registry.capture_contribution(state.domains.as_ref().ok_or_else(unavailable)?,&life,&ctx.access.consumer_binding,&ctx.access.consumer_module,&entry.owner,service,target)?};
  let ticket=state.remote_calls.start(&ctx.access.consumer_binding,&ctx.access.consumer_module,&uuid::Uuid::new_v4().to_string(),super::SERVICE)?.inherit_cancellation(ctx.ticket);
  crate::plugin_host::remote::invoke::call(state,&access,args.clone(),ctx.deadline,&ticket,&Default::default())?;
  ctx.check()?;Ok(Value::Null)
 }
}
