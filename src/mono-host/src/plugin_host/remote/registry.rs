use super::events::Delivery;
mod catalog;
use crate::plugin_host::manifest::Trust;
use super::{access::{self,Access},contract};
use crate::{models::plugin_host::{DesiredState,ErrorCode,HostError,Result,RuntimeState,remote::ProviderRuntime},plugin_host::{gateway::Binding,lifecycle::Lifecycle,repository}};
use serde_json::{json,Value};
use std::{collections::BTreeMap,sync::{atomic::{AtomicBool,Ordering},Arc,Weak}};

// These policies are supplied by compiled host adapters, not plugin metadata.
pub type Policies=BTreeMap<String,BTreeMap<String,Vec<String>>>;
struct Provider{binding:Binding,module:String,runtime:ProviderRuntime,carrier:&'static str,version:String,methods:Value,contributions:Vec<crate::remote_contracts::contributions::Contribution>,policy:BTreeMap<String,Vec<String>>,lease:Weak<AtomicBool>,events:BTreeMap<String,super::schema::Schema>,event_metadata:Value,event_policy:BTreeMap<String,Vec<String>>,native:BTreeMap<String,Arc<super::native::Endpoint>>}
struct Handle{consumer:Binding,module:String,methods:BTreeMap<String,Access>,events:BTreeMap<String,Access>}
#[derive(Default)]pub struct Registry{providers:BTreeMap<String,Arc<Provider>>,handles:BTreeMap<String,Handle>,events:super::events::Events,source_instances: Vec<(String,String)>}
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Remote service handle is not authorized")}
fn same(left:&Binding,right:&Binding)->bool{left.plugin_id==right.plugin_id && left.instance_id==right.instance_id && left.revision==right.revision}
fn live(lease:&Weak<AtomicBool>)->bool{lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))}
impl Registry{
 pub fn action_handler_available(&self, owner:&Binding, callback:&crate::plugin_host::plugin_actions::Callback)->bool {
  self.providers.get(&callback.service).is_some_and(|p|p.runtime==ProviderRuntime::HostJs && same(&p.binding,owner)
   && live(&p.lease) && p.module==callback.module && p.methods.get(&callback.method).is_some_and(|method| method["output"]==json!({"type":"null"})))
 }
 pub fn capture_action_handler(&self,life:&Lifecycle,parent:&Access,owner:&Binding,
   callback:&crate::plugin_host::plugin_actions::Callback,params:&Value)->Result<Access>{
  if !self.action_handler_available(owner,callback) {return Err(denied());}
  let provider=self.providers.get(&callback.service).ok_or_else(denied)?;
  if !super::schema::Schema::parse(&provider.methods[&callback.method]["input"]).is_some_and(|schema|schema.accepts(params)){
   return Err(HostError::invalid("Plugin action handler input is incompatible"));
  }
  access::authorize_action_handler(life,parent,owner,&callback.module,&callback.service,&callback.method)
 }
 pub fn is_host_js_binding(&self,binding:&Binding)->bool{self.providers.values().any(|provider|provider.runtime==ProviderRuntime::HostJs && same(&provider.binding,binding))}
 pub fn publish_rust(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,binding:&Binding,module:&str,services:&Value,policies:&Policies,event_policies:&Policies,implementations:super::native::Methods)->Result<()>{
  self.publish_native(db,lifecycle,binding,module,services,policies,event_policies,implementations,ProviderRuntime::Rust)
 }
 /// A compiled Desktop endpoint is registered by the authenticated desktop session.
 /// It uses the same descriptor, policy, handle and endpoint machinery as Host Rust.
 pub fn publish_desktop(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,binding:&Binding,module:&str,services:&Value,policies:&Policies,event_policies:&Policies,implementations:super::native::Methods)->Result<()>{
  self.publish_native(db,lifecycle,binding,module,services,policies,event_policies,implementations,ProviderRuntime::Rust)?;
  for provider in self.providers.values_mut().filter(|provider|same(&provider.binding,binding)) {
   Arc::get_mut(provider).expect("new provider has not escaped the registry").carrier="desktop";
  }
  Ok(())
 }
 pub fn publish_native(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,binding:&Binding,module:&str,services:&Value,policies:&Policies,event_policies:&Policies,implementations:super::native::Methods,runtime:ProviderRuntime)->Result<()>{
  let package=repository::get(db,&binding.plugin_id)?.ok_or_else(denied)?;
  if runtime==ProviderRuntime::Rust && package.trust!=Trust::Builtin{return Err(denied());}
  let declaration=package.manifest.modules.iter().find(|item|item.id==module && item.runtime==runtime.module()).ok_or_else(denied)?;
  let contracts=contract::methods(services,&declaration.provides)?;
  if implementations.len()!=contracts.len(){return Err(HostError::invalid("Rust service implementations do not match their contracts"));}
  let mut endpoints=BTreeMap::new();
  for (id,methods) in implementations{
   let declared=contracts.get(&id).ok_or_else(||HostError::invalid("Undeclared Rust service"))?;
   if methods.len()!=declared.len() || methods.keys().any(|name|!declared.contains_key(name)){
    let missing:Vec<_>=declared.keys().filter(|name|!methods.contains_key(*name)).cloned().collect();
    let extra:Vec<_>=methods.keys().filter(|name|!declared.contains_key(*name)).cloned().collect();
    return Err(HostError::invalid(format!("Rust service {id} methods do not match its contract (missing: {}; extra: {})",missing.join(", "),extra.join(", "))));
   }
   endpoints.insert(id,methods.into_iter().map(|(name,method)|{let contract=declared[&name].clone();(name,Arc::new(super::native::Endpoint::new(method,contract)))}).collect());
  }
  self.publish_runtime(db,lifecycle,binding,module,services,policies,event_policies,runtime)?;
  // Newly published providers have not escaped this mutable registry borrow.
  for (id,methods) in endpoints{Arc::get_mut(self.providers.get_mut(&id).unwrap()).unwrap().native=methods;}
  Ok(())
 }
 pub fn rust_endpoint(&self,access:&Access)->Result<Arc<super::native::Endpoint>>{
  access.check()?;
  self.providers.get(&access.service).filter(|provider|provider.runtime==access.runtime && same(&provider.binding,&access.binding) && live(&provider.lease)).and_then(|provider|provider.native.get(&access.method)).cloned().ok_or_else(denied)
 }
 pub fn standard_cover_binding(&self,binding:&Binding,service:&str)->bool{self.providers.get(service).is_some_and(|provider|same(&provider.binding,binding) && live(&provider.lease) && Self::standard_cover(provider))}
 fn standard_cover(provider:&Provider)->bool{provider.runtime==ProviderRuntime::HostJs && provider.version=="1.0.0" && (provider.methods==super::covers::methods() || (provider.runtime==ProviderRuntime::HostJs && provider.methods==crate::plugin_host::host_js::source_methods(super::covers::methods(),"covers"))) && provider.policy==super::covers::method_policy()}
 pub fn capture_cover_source(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,id:&str)->Result<Access>{self.prune();let music=self.providers.iter().find(|(service,provider)|Self::standard_music(provider) && super::sources::provider_id(&provider.binding,service)==id).map(|(_,provider)|Arc::clone(provider)).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Music provider is unavailable"))?;let mut covers=self.providers.iter().filter(|(_,provider)|Self::standard_cover(provider)&&same(&music.binding,&provider.binding)&&music.module==provider.module);let (service,provider)=covers.next().ok_or_else(||HostError::new(ErrorCode::Unsupported,"Provider has no standard cover service"))?;if covers.next().is_some(){return Err(denied());}access::authorize_covers(db,lifecycle,consumer,&provider.binding,&provider.module,service,provider.runtime)}

 pub fn music_id_for_origin(&self,origin:&crate::models::plugin_host::source_origin::SourceOrigin)->Result<String>{
  let provider=self.providers.get(&origin.service_id).filter(|provider|origin.schema_version==1 && origin.contract_version=="3.0.0" && Self::standard_music(provider) && live(&provider.lease) && provider.binding.plugin_id==origin.plugin_id && provider.binding.revision==origin.revision && provider.module==origin.module_id).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Saved source revision is unavailable"))?;Ok(super::sources::provider_id(&provider.binding,&origin.service_id))
 }
 pub fn standard_music_binding(&self,binding:&Binding,service:&str)->bool{self.providers.get(service).is_some_and(|provider|same(&provider.binding,binding) && live(&provider.lease) && Self::standard_music(provider))}
 pub fn standard_lyrics_binding(&self,binding:&Binding,service:&str)->bool{self.providers.get(service).is_some_and(|provider|same(&provider.binding,binding) && live(&provider.lease) && Self::standard_lyrics(provider))}
 fn standard_lyrics(provider:&Provider)->bool{provider.runtime==ProviderRuntime::HostJs && provider.version=="1.0.0" && (super::lyrics::matches_methods(&provider.methods) || (provider.runtime==ProviderRuntime::HostJs && [ "lyrics", "lyrics-companion" ].iter().any(|kind|provider.methods==crate::plugin_host::host_js::source_methods(super::lyrics::methods(),kind)))) && (provider.policy==super::lyrics::method_policy() || (provider.runtime==ProviderRuntime::HostJs && provider.policy==[("resolve".into(),vec!["source.use".into(),"source.lyrics.read".into()])].into()))}
 pub fn lyrics_catalog(&self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding)->Result<Vec<Value>>{
  access::authorize_source_consumer(db,lifecycle,consumer,access::SourceRole::Catalog)?;let available=self.available(db,lifecycle)?;let mut values=Vec::new();for (service,provider) in &self.providers{if !Self::standard_lyrics(provider) || !available.iter().any(|export|export.service_id==*service){continue;}let package=repository::get(db,&provider.binding.plugin_id)?.ok_or_else(denied)?;let search_service=if provider.runtime==ProviderRuntime::HostJs && provider.methods.get("search").is_none(){self.providers.iter().find(|(_,music)|Self::standard_music(music)&&same(&music.binding,&provider.binding)&&music.module==provider.module).map(|(id,_)|id).unwrap_or(service)}else{service};values.push(json!({"id":super::sources::provider_id(&provider.binding,search_service),"name":package.manifest.name,"pluginId":provider.binding.plugin_id,"runtime":provider.runtime,"enabled":true,"instanceId":provider.binding.instance_id,"moduleId":provider.module,"covers":self.providers.values().any(|cover|Self::standard_cover(cover) && same(&cover.binding,&provider.binding) && cover.module==provider.module)}));}Ok(values)
 }
 pub fn capture_download_cover(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,id:&str)->Result<Access>{
  self.prune();let music=self.providers.iter().find(|(service,provider)|Self::standard_music(provider) && super::sources::provider_id(&provider.binding,service)==id).map(|(_,provider)|Arc::clone(provider)).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Music source is unavailable"))?;
  let mut selected=self.providers.iter().filter(|(_,provider)|Self::standard_cover(provider) && same(&music.binding,&provider.binding) && music.module==provider.module);
  let (service,provider)=selected.next().ok_or_else(||HostError::new(ErrorCode::Unsupported,"Music source does not provide covers"))?;
  if selected.next().is_some(){return Err(HostError::new(ErrorCode::Conflict,"Music source has ambiguous cover services"));}
  access::authorize_download_cover(db,lifecycle,consumer,&provider.binding,&provider.module,service,provider.runtime)
 }
 pub fn capture_download_lyrics(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,id:&str)->Result<Access>{
  self.prune();
  let music=self.providers.iter().find(|(service,provider)|Self::standard_music(provider) && super::sources::provider_id(&provider.binding,service)==id).map(|(_,provider)|Arc::clone(provider)).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Music source is unavailable"))?;
  let mut selected=self.providers.iter().filter(|(_,provider)|Self::standard_lyrics(provider) && same(&music.binding,&provider.binding) && music.module==provider.module);
  let (service,provider)=selected.next().ok_or_else(||HostError::new(ErrorCode::Unsupported,"Music source does not provide lyrics"))?;
  if selected.next().is_some(){return Err(HostError::new(ErrorCode::Conflict,"Music source has ambiguous lyrics services"));}
  access::authorize_download_lyrics(db,lifecycle,consumer,&provider.binding,&provider.module,service,provider.runtime)
 }
 pub fn capture_lyrics_source(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,id:&str,method:&str)->Result<(Access,String)>{
  self.prune();let music=if method=="resolve"{self.providers.iter().find(|(service,provider)|Self::standard_music(provider) && super::sources::provider_id(&provider.binding,service)==id).map(|(_,provider)|Arc::clone(provider))}else{None};
  let mut selected=self.providers.iter().filter(|(service,provider)|Self::standard_lyrics(provider) && (super::sources::provider_id(&provider.binding,service)==id || music.as_ref().is_some_and(|music|same(&music.binding,&provider.binding) && music.module==provider.module)));
  let (service,provider)=selected.next().ok_or_else(||HostError::new(ErrorCode::Unsupported,"Selected provider does not expose a standard lyrics service"))?;if selected.next().is_some(){return Err(HostError::new(ErrorCode::Conflict,"Selected provider has ambiguous lyrics services"));}
  let access=access::authorize_lyrics(db,lifecycle,consumer,&provider.binding,&provider.module,service,method,provider.runtime)?;let package=repository::get(db,&provider.binding.plugin_id)?.ok_or_else(denied)?;Ok((access,package.manifest.name))
 }
 fn standard_music(provider:&Provider)->bool{provider.version=="3.0.0" && (provider.methods==super::music::methods() || (provider.runtime==ProviderRuntime::HostJs && provider.methods==crate::plugin_host::host_js::source_methods(super::music::methods(),"music"))) && provider.policy==super::music::method_policy()}
 pub fn music_catalog(&self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding)->Result<Vec<Value>>{
  access::authorize_source_consumer(db,lifecycle,consumer,access::SourceRole::Catalog)?;let available=self.available(db,lifecycle)?;let mut values=Vec::new();
  for (service,provider) in &self.providers{if !Self::standard_music(provider) || !available.iter().any(|export|export.service_id==*service){continue;}let package=repository::get(db,&provider.binding.plugin_id)?.ok_or_else(denied)?;values.push(json!({"id":super::sources::provider_id(&provider.binding,service),"name":package.manifest.name,"pluginId":provider.binding.plugin_id,"runtime":provider.runtime,"enabled":true,"instanceId":provider.binding.instance_id,"moduleId":provider.module,"covers":self.providers.values().any(|cover|Self::standard_cover(cover) && same(&cover.binding,&provider.binding) && cover.module==provider.module)}));}Ok(values)
 }
 pub fn capture_music_source(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,id:&str,method:&str)->Result<(Access,String)>{
  self.prune();let (service,provider)=self.providers.iter().find(|(service,provider)|Self::standard_music(provider) && super::sources::provider_id(&provider.binding,service)==id).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Selected standard music provider is unavailable"))?;
  let access=access::authorize_sources(db,lifecycle,consumer,&provider.binding,&provider.module,service,method,provider.runtime)?;let package=repository::get(db,&provider.binding.plugin_id)?.ok_or_else(denied)?;Ok((access,package.manifest.name))
 }
 pub fn capture_music_playback(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,id:&str,method:&str)->Result<Access>{
  if !matches!(method,"qualities"|"resolve"){return Err(denied());}
  self.prune();let (service,provider)=self.providers.iter().find(|(service,provider)|Self::standard_music(provider) && super::sources::provider_id(&provider.binding,service)==id).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Selected standard music provider is unavailable"))?;
  access::authorize_playback(db,lifecycle,consumer,&provider.binding,&provider.module,service,method,provider.runtime)
 }
 pub fn available(&self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle)->Result<Vec<crate::models::plugin_host::ServiceExport>>{
  self.available_matching(db,lifecycle, |_| true)
 }
 fn available_matching(&self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,include:impl Fn(&Provider)->bool)->Result<Vec<crate::models::plugin_host::ServiceExport>>{
  if lifecycle.require_gateway().is_err(){return Ok(Vec::new());}
  let mut services=Vec::new();
  for (id,provider) in &self.providers{
   if !include(provider) || !live(&provider.lease){continue;}let Some(package)=repository::get(db,&provider.binding.plugin_id)? else{continue;};
   let Ok(instance)=lifecycle.authorize(&provider.binding.plugin_id,&provider.binding.instance_id,provider.runtime.execute_permission()) else{continue;};
   if provider.runtime.execute_permission().is_some_and(|permission| !package.grants.iter().any(|p|p==permission)) || package.desired!=DesiredState::Enabled || package.revision!=provider.binding.revision || package.data_version!=package.manifest.data_version || instance.revision!=provider.binding.revision || instance.state!=RuntimeState::Running || !instance.host_owned{continue;}
   if package.manifest.modules.iter().any(|module|module.id==provider.module && module.runtime==provider.runtime.module() && module.provides.iter().any(|service|service.service_id==*id && service.version==provider.version)){services.push(crate::models::plugin_host::ServiceExport{service_id:id.clone(),version:provider.version.clone()});}
  }
  Ok(services)
 }
 pub fn publish_source_availability(&mut self,db:&impl crate::plugin_host::repository::Catalog,life:&Lifecycle)->Result<()>{
  use crate::plugin_host::sources_remote::SERVICE;
  if self.rust_provider_binding(SERVICE,SERVICE).is_none(){return Ok(());}
  let next = self.available_matching(db,life,|provider| Self::standard_music(provider) || Self::standard_lyrics(provider) || Self::standard_cover(provider))?
   .into_iter().filter_map(|export| {
    let provider = self.providers.get(&export.service_id)?;
    Some((export.service_id,provider.binding.instance_id.clone()))
   }).collect::<Vec<_>>();
  if next != self.source_instances {
   self.emit_latest_rust(SERVICE,SERVICE,"sourcesChanged",&Value::Null)?;
   self.source_instances=next;
  }
  Ok(())
 }
 pub fn capture_music_download(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,id:&str,method:&str)->Result<Access>{
  if !matches!(method,"qualities"|"resolve"){return Err(denied());}self.prune();let (service,provider)=self.providers.iter().find(|(service,provider)|Self::standard_music(provider) && super::sources::provider_id(&provider.binding,service)==id).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Selected standard music provider is unavailable"))?;
  access::authorize_download(db,lifecycle,consumer,&provider.binding,&provider.module,service,method,provider.runtime)
 }
 pub fn prune(&mut self){self.providers.retain(|_,provider|live(&provider.lease));self.handles.retain(|_,handle|handle.methods.values().chain(handle.events.values()).any(|access|access.check().is_ok()));self.events.prune();}
 
 fn publish_runtime(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,binding:&Binding,module:&str,services:&Value,policies:&Policies,event_policies:&Policies,runtime:ProviderRuntime)->Result<()>{
  lifecycle.require_gateway()?;
  self.prune();let package=repository::get(db,&binding.plugin_id)?.ok_or_else(denied)?;
  let instance=lifecycle.authorize(&binding.plugin_id,&binding.instance_id,runtime.execute_permission())?;
  if runtime.execute_permission().is_some_and(|permission| !package.grants.iter().any(|grant|grant==permission)) || package.desired!=DesiredState::Enabled || package.revision!=binding.revision || package.data_version!=package.manifest.data_version || instance.revision!=binding.revision || instance.state!=RuntimeState::Running || !instance.host_owned{return Err(denied());}
  let declaration=package.manifest.modules.iter().find(|item|item.id==module && item.runtime==runtime.module()).ok_or_else(denied)?;
  let verified=contract::methods(services,&declaration.provides)?;
  if policies.keys().chain(event_policies.keys()).any(|id|!verified.contains_key(id)){return Err(denied());}
  let mut pending=Vec::new();
  for service in services.as_array().unwrap(){
   let id=service["serviceId"].as_str().unwrap();let policy=policies.get(id).ok_or_else(denied)?;
   if policy.is_empty() || policy.iter().any(|(method,permissions)|!verified[id].contains_key(method) || permissions.is_empty() || permissions.len()>32 || permissions.iter().any(|permission|permission.is_empty() || permission.len()>128)){return Err(denied());}
   let events=contract::event_schemas(service)?;let event_policy=event_policies.get(id).cloned().unwrap_or_default();
   if event_policy.iter().any(|(topic,permissions)|!events.contains_key(topic) || permissions.is_empty() || permissions.len()>32 || permissions.iter().any(|permission|!crate::plugin_host::manifest::valid_name(permission))){return Err(denied());}
   if self.providers.contains_key(id){return Err(HostError::new(ErrorCode::Conflict,"Remote service already has a provider"));}
   pending.push((id.to_string(),Arc::new(Provider{binding:binding.clone(),module:module.into(),runtime,carrier:"host",version:service["version"].as_str().unwrap().into(),methods:service["methods"].clone(),contributions:crate::remote_contracts::contributions::read(service)?,policy:policy.clone(),lease:instance.lease(),events,event_metadata:service.get("events").cloned().unwrap_or_else(||json!({})),event_policy,native:BTreeMap::new()})));
  }
  if self.providers.len()+pending.len()>128{return Err(HostError::new(ErrorCode::Conflict,"Remote service registry is full"));}
  self.providers.extend(pending);Ok(())
 }
 fn callable_provider(&self,service:&str)->Result<&Provider>{
  let provider=self.providers.get(service).filter(|provider|live(&provider.lease)).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Remote service is unavailable"))?;
  // Reserved for authenticated slot clicks; there is no ordinary RPC import.
  if provider.runtime==ProviderRuntime::HostJs && service==format!("{}.ui-actions",provider.binding.plugin_id) {return Err(denied());}
  Ok(provider)
 }
 /// Internal protocol-neutral directory used by trusted native contribution consumers.
 pub(crate) fn extension_entries(&self,extension:&str,runtime:ProviderRuntime)->Vec<(Binding,String,Value)>{
    self.providers.iter().filter(|(service,provider)|provider.runtime==runtime&&self.callable_provider(service).is_ok())
        .flat_map(|(service,provider)|provider.contributions.iter().filter(move|entry|entry.extension==extension&&provider.policy.contains_key(&entry.method))
            .map(move|entry|(provider.binding.clone(),provider.module.clone(),json!({"pluginId":provider.binding.plugin_id,"serviceId":service,"method":entry.method,
                "input":provider.methods[&entry.method]["input"],"id":entry.id,"metadata":entry.metadata}))))
        .collect()
 }
 pub(crate) fn method_contributions(&self,owner:&Binding,module:&str,service:&str,method:&str,extension:&str)->Result<(Value,Vec<crate::remote_contracts::contributions::Contribution>)>{
    let provider=self.callable_provider(service)?;
    if !same(&provider.binding,owner)||provider.module!=module||!provider.policy.contains_key(method){return Err(denied());}
    Ok((provider.methods[method]["input"].clone(),provider.contributions.iter().filter(|entry|entry.extension==extension&&entry.method==method).cloned().collect()))
 }
 pub(crate) fn has_contribution(&self,service:&str,method:&str,extension:&str)->bool{
    self.callable_provider(service).is_ok_and(|provider|provider.policy.contains_key(method)&&provider.contributions.iter().any(|entry|entry.extension==extension&&entry.method==method))
 }
 pub fn capture_contribution(&self, db: &impl crate::plugin_host::repository::Catalog, lifecycle: &Lifecycle,
    consumer: &Binding, module: &str, owner: &Binding, service: &str, method: &str) -> Result<Access> {
    let provider = self.callable_provider(service)?;
    if !same(&provider.binding, owner) { return Err(denied()); }
    let policy = provider.policy.get(method).ok_or_else(denied)?;
    let permissions: Vec<_> = policy.iter().map(String::as_str).collect();
    access::authorize_contribution(db, lifecycle, consumer, module, &provider.binding, &provider.module,
        service, &provider.version, method, &permissions, provider.runtime)
 }
 pub fn capture_by_service(&self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,module:&str,service:&str,method:&str)->Result<Access>{
  lifecycle.require_gateway()?;
  let provider=self.callable_provider(service)?;
  let policy=provider.policy.get(method).ok_or_else(denied)?;
  let permissions:Vec<_>=policy.iter().map(String::as_str).collect();
  access::authorize_runtime(db,lifecycle,consumer,module,&provider.binding,&provider.module,service,&provider.version,method,&permissions,provider.runtime)
 }
 pub fn resolve(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,module:&str,service:&str)->Result<Value>{
  lifecycle.require_gateway()?;
  self.prune();
  let provider=self.callable_provider(service)?;
  let mut methods=BTreeMap::new();let mut metadata=serde_json::Map::new();let mut failure=None;
  for (method,permissions) in &provider.policy{
   let permissions:Vec<_>=permissions.iter().map(String::as_str).collect();
   match access::authorize_runtime(db,lifecycle,consumer,module,&provider.binding,&provider.module,service,&provider.version,method,&permissions,provider.runtime){
    Ok(access)=>{methods.insert(method.clone(),access);metadata.insert(method.clone(),json!({"input":provider.methods[method]["input"],"output":provider.methods[method]["output"],"permissions":permissions}));},
    Err(error)=>{if failure.is_none(){failure=Some(error);}},
   }
  }
  let mut events=BTreeMap::new();let mut event_metadata=serde_json::Map::new();
  for(topic,permissions)in &provider.event_policy{let permissions:Vec<_>=permissions.iter().map(String::as_str).collect();if let Ok(access)=access::authorize_runtime(db,lifecycle,consumer,module,&provider.binding,&provider.module,service,&provider.version,topic,&permissions,provider.runtime){events.insert(topic.clone(),access);event_metadata.insert(topic.clone(),json!({"schema":provider.event_metadata[topic],"permissions":permissions}));}}
  if methods.is_empty() && events.is_empty(){return Err(failure.unwrap_or_else(denied));}
  let id=uuid::Uuid::new_v4().to_string();let descriptor=json!({"handle":id,"serviceId":service,"version":provider.version,"provider":{"pluginId":provider.binding.plugin_id,"instanceId":provider.binding.instance_id,"revision":provider.binding.revision,"moduleId":provider.module,"runtime":provider.runtime,"carrier":provider.carrier},"methods":metadata,"events":event_metadata});
  self.handles.insert(id,Handle{consumer:consumer.clone(),module:module.into(),methods,events});Ok(descriptor)
 }
 // Capture under the registry lock, then release it before invoking Node.
 // The access object pins the original provider and rechecks both leases.
 pub fn capture(&self,consumer:&Binding,module:&str,handle:&str,method:&str)->Result<Access>{
  let handle=self.handles.get(handle).ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Remote service handle is no longer available"))?;
  if !same(&handle.consumer,consumer) || handle.module!=module{return Err(denied());}
  let access=handle.methods.get(method).ok_or_else(denied)?;access.check()?;Ok(access.clone())
 }
 pub fn capture_authorized(&self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,module:&str,handle:&str,method:&str)->Result<Access>{
  let access=self.capture(consumer,module,handle,method)?;let provider=self.providers.get(&access.service).filter(|provider|same(&provider.binding,&access.binding)).ok_or_else(denied)?;
  let permissions:Vec<_>=access.permissions.iter().map(String::as_str).collect();
  access::authorize_runtime(db,lifecycle,consumer,module,&provider.binding,&provider.module,&access.service,&provider.version,method,&permissions,provider.runtime)
 }
 pub fn capture_music_resource(&self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,module:&str,handle:&str)->Result<Access>{
  let access=self.capture_authorized(db,lifecycle,consumer,module,handle,"resolve")?;let provider=self.providers.get(&access.service).ok_or_else(denied)?;
  if provider.version!="3.0.0" || provider.methods!=super::music::methods(){return Err(HostError::new(ErrorCode::Unsupported,"Resource references require the music provider contract"));}if !access.permissions.iter().any(|permission|permission=="source.use"){return Err(denied());}Ok(access)
 }
 pub fn authorize_resource_reader(&self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,module:&str,captured:&Access)->Result<Access>{
  captured.check()?;let provider=self.providers.get(&captured.service).filter(|provider|same(&provider.binding,&captured.binding)).ok_or_else(denied)?;
  if !same(&captured.consumer_binding,consumer) || captured.method!="readResource" || captured.resource_lease().is_none() || provider.version!="3.0.0" || provider.methods!=super::music::methods(){return Err(denied());}
  let access=if captured.is_compiled_download(){if module!="service"{return Err(denied());}access::authorize_download(db,lifecycle,consumer,&provider.binding,&provider.module,&captured.service,"readResource",provider.runtime)?}else if captured.is_compiled_playback(){if module!="service"{return Err(denied());}access::authorize_playback(db,lifecycle,consumer,&provider.binding,&provider.module,&captured.service,"readResource",provider.runtime)?}else{access::authorize_runtime(db,lifecycle,consumer,module,&provider.binding,&provider.module,&captured.service,&provider.version,"readResource",&["source.use","source.media.read"],provider.runtime)?}.preserve_resource_scope(captured);access.check()?;Ok(access)
 }
 pub fn subscribe(&mut self,consumer:&Binding,module:&str,id:&str,topic:&str,subscription_id:String,defer_activation:bool,band_count:Option<u16>)->Result<Value>{
  let handle=self.handles.get(id).filter(|h|same(&h.consumer,consumer) && h.module==module).ok_or_else(denied)?;let access=handle.events.get(topic).ok_or_else(denied)?.clone();self.events.subscribe(consumer,module,Some(id),topic,access,subscription_id,defer_activation,band_count)
 }
 pub fn subscribe_by_service(&mut self,db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,module:&str,service:&str,topic:&str,expected:Option<&super::expected::ExpectedProvider>,subscription_id:String,defer_activation:bool,band_count:Option<u16>)->Result<Value>{
  lifecycle.require_gateway()?;
  let provider=self.callable_provider(service)?;
  let permissions:Vec<_>=provider.event_policy.get(topic).ok_or_else(denied)?.iter().map(String::as_str).collect();
  let access=access::authorize_runtime(db,lifecycle,consumer,module,&provider.binding,&provider.module,service,&provider.version,topic,&permissions,provider.runtime)?;
  if let Some(expected)=expected{expected.check(&access.binding)?;}
  self.events.subscribe(consumer,module,None,topic,access,subscription_id,defer_activation,band_count)
 }
 pub fn bind_event_sink(&mut self,consumer:&Binding,module:&str,sink:std::sync::Arc<dyn Fn(Value)+Send+Sync>){self.events.bind_sink(consumer,module,sink);}
 pub fn activate_event(&mut self,consumer:&Binding,module:&str,id:&str)->Result<()>{self.events.activate(consumer,module,id)}
 pub fn acknowledge_event(&mut self,consumer:&Binding,module:&str,id:&str,sequence:u64)->Result<()>{self.events.acknowledge(consumer,module,id,sequence)}
 pub fn unsubscribe(&mut self,consumer:&Binding,module:&str,id:&str)->Result<()>{self.events.unsubscribe(consumer,module,id)}
 pub fn emit(&mut self,binding:&Binding,service:&str,topic:&str,data:&Value)->Result<Value>{
  self.emit_with_delivery(binding,service,topic,data,Delivery::Default)
 }
 pub fn emit_with_delivery(&mut self,binding:&Binding,service:&str,topic:&str,data:&Value,delivery:Delivery)->Result<Value>{
  let provider=self.providers.get(service).filter(|p|same(&p.binding,binding) && live(&p.lease)).ok_or_else(denied)?;
  if !provider.events.get(topic).is_some_and(|schema|schema.accepts(data)){return Err(HostError::invalid("Remote event does not match its declared schema"));}
  self.events.publish(binding,service,topic,data,delivery)
 }
 // Compiled producers can run inside an authorized commit. Resolve their
 // registered generation here without taking the lifecycle mutex again.
 pub fn rust_provider_binding(&self,plugin:&str,service:&str)->Option<Binding>{
  self.providers.get(service).filter(|provider|provider.runtime==ProviderRuntime::Rust && provider.binding.plugin_id==plugin && live(&provider.lease)).map(|provider|provider.binding.clone())
 }
 pub fn emit_rust(&mut self,plugin:&str,service:&str,topic:&str,data:&Value)->Result<Value>{
  let binding=self.rust_provider_binding(plugin,service).ok_or_else(denied)?;
  self.emit(&binding,service,topic,data)
 }
 pub fn emit_latest_rust(&mut self,plugin:&str,service:&str,topic:&str,data:&Value)->Result<Value>{
  let binding=self.rust_provider_binding(plugin,service).ok_or_else(denied)?;
  self.emit_with_delivery(&binding,service,topic,data,Delivery::Latest)
 }
 pub fn spectrum_band_counts(&mut self,binding:&Binding,service:&str)->std::collections::BTreeSet<u16>{
  self.events.spectrum_band_counts(binding,service)
 }
 pub fn emit_spectrum(&mut self,binding:&Binding,service:&str,count:u16,data:&Value)->Result<Value>{
  let provider=self.providers.get(service).filter(|p|same(&p.binding,binding) && live(&p.lease)).ok_or_else(denied)?;
  if !provider.events.get("spectrum").is_some_and(|schema|schema.accepts(data)){return Err(HostError::invalid("Invalid spectrum frame"));}
  self.events.publish_selected(binding,service,"spectrum",data,Delivery::Latest,Some(count))
 }
 pub fn emit_owned_rust(&mut self,provider:&Binding,consumer:&Binding,service:&str,topic:&str,data:&Value)->Result<Value>{
  let registered=self.providers.get(service).filter(|p|same(&p.binding,provider) && live(&p.lease)).ok_or_else(denied)?;
  if !registered.events.get(topic).is_some_and(|schema|schema.accepts(data)){return Err(HostError::invalid("Remote event does not match its declared schema"));}
  self.events.emit_owned(provider,consumer,service,topic,data)
 }
 pub fn clear_owned_process_events(&mut self,provider:&Binding,consumer:&Binding,service:&str,process:&str){self.events.clear_owned_process(provider,consumer,service,process);}
 pub fn release(&mut self,consumer:&Binding,module:&str,id:&str)->Result<()>{
  if !self.handles.get(id).is_some_and(|handle|same(&handle.consumer,consumer) && handle.module==module){return Err(denied());}self.handles.remove(id);self.events.release(id);Ok(())
 }
}
