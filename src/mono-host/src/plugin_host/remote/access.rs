use crate::plugin_host::manifest::Trust;
use crate::plugin_host::manifest::EXECUTE;
use crate::{models::plugin_host::{DesiredState,ErrorCode,HostError,Result,RuntimeState,remote::ProviderRuntime},plugin_host::{gateway::Binding,lifecycle::Lifecycle,repository}};
use std::sync::{atomic::{AtomicBool,Ordering},Weak};
use std::time::Instant;
#[derive(Clone)]struct ResourceScope{lease:Weak<AtomicBool>,expires:Instant}

fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Remote service access is not authorized")}
#[derive(Clone)]pub struct Access{consumer:Weak<AtomicBool>,provider:Weak<AtomicBool>,gateway:Option<Weak<AtomicBool>>,resource:Option<ResourceScope>,public_service:bool,compiled_playback:bool,compiled_download:bool,pub consumer_binding:Binding,pub consumer_module:String,pub permissions:Vec<String>,pub binding:Binding,pub provider_module:String,pub service:String,pub method:String,pub runtime:ProviderRuntime}
impl Access{
 pub fn check_gateway(&self)->Result<()>{if self.gateway.as_ref().is_some_and(|lease|!lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))){return Err(HostError::new(ErrorCode::ServiceUnavailable,"Service gateway generation was revoked"));}Ok(())}
 pub fn is_public_service(&self)->bool{self.public_service}
 pub fn is_compiled_playback(&self)->bool{self.compiled_playback}
 pub fn is_compiled_download(&self)->bool{self.compiled_download}
 pub fn allows_resource(&self)->bool{self.compiled_playback || self.compiled_download || self.permissions.iter().any(|permission|permission=="source.use")}
 pub fn resource_reader(&self,lease:Weak<AtomicBool>,expires:Instant)->Self{let mut value=self.clone();value.method="readResource".into();value.resource=Some(ResourceScope{lease,expires});value}
 pub fn preserve_resource_scope(mut self,source:&Self)->Self{self.resource=source.resource.clone();self}
 pub fn resource_lease(&self)->Option<Weak<AtomicBool>>{self.resource.as_ref().map(|scope|scope.lease.clone())}
 pub fn deadline(&self,deadline:crate::plugin_host::requests::Deadline)->crate::plugin_host::requests::Deadline{self.resource.as_ref().map_or(deadline,|scope|deadline.limit(scope.expires))}
 pub fn provider_lease(&self)->Weak<AtomicBool>{self.provider.clone()}
 pub fn consumer_lease(&self)->Weak<AtomicBool>{self.consumer.clone()}
 // Call this after IO and before publishing a business result. Revocation of
 // either authenticated instance invalidates an already captured access.
 pub fn check(&self)->Result<()>{self.check_gateway()?;if self.resource.as_ref().is_some_and(|scope|scope.expires<=Instant::now() || !scope.lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))){return Err(HostError::new(ErrorCode::ServiceUnavailable,"Remote request scope expired or was revoked"));}if [&self.consumer,&self.provider].iter().all(|lease|lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))){Ok(())}else{Err(HostError::new(ErrorCode::PluginDisabled,"Remote service participant was revoked"))}}
}

// Module identities and required permissions must come from the authenticated
// connection and the host's semantic service policy, never from RPC params or
// a provider's self-declared access requirements. This handles fixed services;
// arbitrary URL/file delegation needs a separate scope-aware adapter.

pub fn authorize_runtime(
 db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,
 consumer:&Binding,consumer_module:&str,provider:&Binding,provider_module:&str,
 service:&str,version:&str,method:&str,permissions:&[&str],runtime:ProviderRuntime,
)->Result<Access>{
 let result=authorize_inner(db,lifecycle,consumer,consumer_module,provider,provider_module,service,version,method,permissions,runtime,Requirements::Declared);
 if service=="mono.subprocess" && result.is_err(){eprintln!("[subprocess] authorization-denied owner={} instance={} method={}",consumer.plugin_id,consumer.instance_id,method);}
 result
}
/// The trusted slot host may invoke only an already registered private callback.
/// Provider identity, exposed service and method are checked by Registry before calling.
pub fn authorize_action_handler(lifecycle: &Lifecycle, parent: &Access, owner: &Binding,
 module: &str, service: &str, method: &str) -> Result<Access> {
 parent.check()?;
 if !matches!((parent.consumer_binding.plugin_id.as_str(),parent.service.as_str(),parent.method.as_str()),
    ("mono.content","mono.plugin-actions-host-service","invokeAction")) { return Err(denied()); }
 let provider = lifecycle.authorize(&owner.plugin_id,&owner.instance_id,Some(EXECUTE))?;
 if provider.revision != owner.revision || !provider.host_owned || provider.state != RuntimeState::Running { return Err(denied()); }
 Ok(Access {
    consumer: parent.consumer_lease(), provider: provider.lease(), gateway: lifecycle.gateway_lease(),
    resource: None, public_service: false, compiled_playback: false, compiled_download: false,
    consumer_binding: parent.consumer_binding.clone(), consumer_module: parent.consumer_module.clone(),
    permissions: Vec::new(), binding: owner.clone(), provider_module: module.into(),
    service: service.into(), method: method.into(), runtime: ProviderRuntime::HostJs,
 })
}

pub(super) fn authorize_contribution(db:&impl repository::Catalog, lifecycle:&Lifecycle, consumer:&Binding, module:&str,
 provider:&Binding, provider_module:&str, service:&str, version:&str, method:&str, permissions:&[&str], runtime:ProviderRuntime)->Result<Access>{
 if repository::get(db,&consumer.plugin_id)?.is_none_or(|package|package.trust != Trust::Builtin) || !lifecycle.authorize(&consumer.plugin_id,&consumer.instance_id,None)?.desktop_owned { return Err(denied()); }
 authorize_inner(db,lifecycle,consumer,module,provider,provider_module,service,version,method,permissions,runtime,Requirements::Contribution)
}
enum Requirements{Contribution,Declared,SourceBroker,CompiledPlayback,CompiledDownload}
pub fn authorize_playback(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,provider:&Binding,module:&str,service:&str,method:&str,runtime:ProviderRuntime)->Result<Access>{
 use sha2::{Digest,Sha256};
 if !matches!(method,"qualities"|"resolve"|"readResource"){return Err(denied());}
 let (bytes, consumer_module, host_owned): (&[u8], _, _) = match consumer.plugin_id.as_str() {
  "mono.playback" => (include_bytes!("../../../../mono-web/src/plugins/playback/package.json"), "service", false),
  #[cfg(windows)]
  "mono.cli" => (include_bytes!("../../../../mono-cli/package.json"), "remote", true),
  _ => return Err(denied()),
 };
 let expected=crate::plugin_host::manifest::parse(bytes,Trust::Builtin,env!("CARGO_PKG_VERSION"))?;
 let package=repository::get(db,&consumer.plugin_id)?.ok_or_else(denied)?;
 if package.trust!=Trust::Builtin || package.manifest!=expected || package.revision!=format!("{:x}",Sha256::digest(bytes)) || package.revision!=consumer.revision{return Err(denied());}
 let instance=lifecycle.authorize(&consumer.plugin_id,&consumer.instance_id,None)?;if instance.host_owned != host_owned{return Err(denied());}
 authorize_inner(db,lifecycle,consumer,consumer_module,provider,module,service,"3.0.0",method,&["playback.read","playback.control","playback.queue.write"],runtime,Requirements::CompiledPlayback)
}
pub fn authorize_download(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,provider:&Binding,module:&str,service:&str,method:&str,runtime:ProviderRuntime)->Result<Access>{
 if !matches!(method,"qualities"|"resolve"|"readResource"){return Err(denied());}
 let consumer_module=source_consumer_module(db,lifecycle,consumer,SourceRole::Download)?;
 authorize_inner(db,lifecycle,consumer,&consumer_module,provider,module,service,"3.0.0",method,&["downloads.read","downloads.enqueue"],runtime,Requirements::CompiledDownload)
}
pub fn authorize_download_lyrics(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,provider:&Binding,module:&str,service:&str,runtime:ProviderRuntime)->Result<Access>{
 let consumer_module=source_consumer_module(db,lifecycle,consumer,SourceRole::Download)?;
 authorize_inner(db,lifecycle,consumer,&consumer_module,provider,module,service,"1.0.0","resolve",&["downloads.read","downloads.enqueue","downloads.lyrics.write"],runtime,Requirements::CompiledDownload)
}
pub fn authorize_download_cover(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,provider:&Binding,module:&str,service:&str,runtime:ProviderRuntime)->Result<Access>{
 let consumer_module=source_consumer_module(db,lifecycle,consumer,SourceRole::Download)?;
 authorize_inner(db,lifecycle,consumer,&consumer_module,provider,module,service,"1.0.0","resolve",&["downloads.read","downloads.enqueue","downloads.covers.write"],runtime,Requirements::SourceBroker)
}
fn authorize_inner(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,consumer_module:&str,provider:&Binding,provider_module:&str,service:&str,version:&str,method:&str,permissions:&[&str],runtime:ProviderRuntime,requirements:Requirements)->Result<Access>{
 lifecycle.require_gateway()?;
 if permissions.is_empty(){return Err(denied());}
 let consumer_package=repository::get(db,&consumer.plugin_id)?.ok_or_else(denied)?;
 let provider_package=repository::get(db,&provider.plugin_id)?.ok_or_else(denied)?;
 for (package,binding) in [(&consumer_package,consumer),(&provider_package,provider)]{
  if package.revision!=binding.revision || package.desired!=DesiredState::Enabled || package.data_version!=package.manifest.data_version{return Err(denied());}
 }
 if runtime==ProviderRuntime::Rust && provider_package.trust!=Trust::Builtin{return Err(denied());}
 if runtime.execute_permission().is_some_and(|permission| !provider_package.grants.iter().any(|grant|grant==permission)){return Err(denied());}
 let consumer_declaration=consumer_package.manifest.modules.iter().find(|module|module.id==consumer_module).ok_or_else(denied)?;
 let provider_declaration=provider_package.manifest.modules.iter().find(|module|module.id==provider_module && module.runtime==runtime.module()).ok_or_else(denied)?;
 if let Some(modules)=provider_declaration.private_services.get(service) {
    if consumer.plugin_id!=provider.plugin_id || consumer.revision!=provider.revision
      || !modules.iter().any(|module|module==consumer_module){return Err(denied());}
 }
 if !provider_declaration.provides.iter().any(|export|export.service_id==service && export.version==version){return Err(denied());}
 if matches!(requirements,Requirements::Declared) {let requirement=consumer_declaration.requires.iter().find(|requirement|requirement.service_id==service).ok_or_else(denied)?;let range=semver::VersionReq::parse(&requirement.version).map_err(|_|denied())?;if !range.matches(&semver::Version::parse(version).map_err(|_|denied())?){return Err(HostError::new(ErrorCode::Unsupported,"Remote service version is incompatible"));}}
 let consumer_instance=lifecycle.authorize(&consumer.plugin_id,&consumer.instance_id,None)?;
 let provider_instance=lifecycle.authorize(&provider.plugin_id,&provider.instance_id,runtime.execute_permission())?;
 // Browser Client instances have no native window ownership. Desktop-native
 // services are available only to native-window Clients or explicitly
 // authorized backend plugins, even when a browser shares an active Host.
 if provider_instance.desktop_owned && !consumer_instance.host_owned && consumer_instance.window_id.is_none(){return Err(HostError::new(ErrorCode::Unsupported,"Desktop service is unavailable to browser clients"));}

 if consumer_instance.revision!=consumer.revision || provider_instance.revision!=provider.revision || (!provider_instance.host_owned || provider_instance.state!=RuntimeState::Running){return Err(denied());}
 const PUBLIC: &str = super::public::GRANT;
 let public_service = matches!(requirements, Requirements::Declared)
    && !provider_declaration.private_services.contains_key(service)
    && super::public::allows(runtime,service,method,permissions)
    && consumer_package.grants.iter().any(|grant| grant == PUBLIC)
    && lifecycle.authorize(&consumer.plugin_id,&consumer.instance_id,Some(PUBLIC)).is_ok();
 for permission in if public_service { &[][..] } else { permissions } {
  if !consumer_package.grants.iter().any(|grant|grant==permission){return Err(denied());}
  lifecycle.authorize(&consumer.plugin_id,&consumer.instance_id,Some(permission))?;
 }
 let access=Access{consumer:consumer_instance.lease(),provider:provider_instance.lease(),gateway:lifecycle.gateway_lease(),resource:None,public_service,compiled_playback:matches!(requirements,Requirements::CompiledPlayback),compiled_download:matches!(requirements,Requirements::CompiledDownload),consumer_binding:consumer.clone(),consumer_module:consumer_module.into(),permissions:permissions.iter().map(|p|p.to_string()).collect(),binding:provider.clone(),provider_module:provider_module.into(),service:service.into(),method:method.into(),runtime};access.check()?;Ok(access)
}
#[derive(Clone,Copy)]pub enum SourceRole{Catalog,Search,Qualities,Lyrics,Covers,Resolve,Download}
impl SourceRole{fn permission(self)->&'static str{match self{Self::Catalog=>"sources.read",Self::Search=>"sources.search",Self::Qualities=>"sources.qualities",Self::Lyrics=>"sources.lyrics",Self::Covers=>"sources.covers.read",Self::Resolve=>"source.media.read",Self::Download=>"downloads.enqueue"}}}
fn source_consumer_module(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,binding:&Binding,role:SourceRole)->Result<String>{
 let package=repository::get(db,&binding.plugin_id)?.ok_or_else(denied)?;
 if package.revision!=binding.revision || package.desired!=DesiredState::Enabled || package.data_version!=package.manifest.data_version{return Err(denied());}
 let instance=lifecycle.authorize(&binding.plugin_id,&binding.instance_id,None)?;
 if instance.revision!=binding.revision{return Err(denied());}
 use crate::models::plugin_host::Runtime;
 let mut candidates=package.manifest.modules.iter().filter(|module|
  matches!(module.runtime,Runtime::HostJs|Runtime::Rust)==instance.host_owned);
 let module=candidates.next().filter(|_|candidates.next().is_none()).ok_or_else(denied)?;
 let dependency=module.requires.iter().find(|requirement|requirement.service_id=="mono.music-source-host-service").ok_or_else(denied)?;
 if !semver::VersionReq::parse(&dependency.version).map_err(|_|denied())?.matches(&semver::Version::new(1,0,0)){return Err(denied());}
 for permission in ["services.call",role.permission()]{
  if !package.grants.iter().any(|grant|grant==permission){return Err(denied());}
  lifecycle.authorize(&binding.plugin_id,&binding.instance_id,Some(permission))?;
 }
 if module.runtime==Runtime::HostJs {
  if !package.grants.iter().any(|grant|grant==EXECUTE){return Err(denied());}
  lifecycle.authorize(&binding.plugin_id,&binding.instance_id,Some(EXECUTE))?;
 }
 Ok(module.id.clone())
}
pub fn authorize_source_consumer(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,binding:&Binding,role:SourceRole)->Result<()>{source_consumer_module(db,lifecycle,binding,role).map(|_|())}
// Provider discovery is delegated by the explicitly imported source broker.
// It does not grant arbitrary direct service access or a wildcard dependency.
pub fn authorize_sources(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,provider:&Binding,module:&str,service:&str,method:&str,runtime:ProviderRuntime)->Result<Access>{
 let role=match method{"search"=>SourceRole::Search,"qualities"=>SourceRole::Qualities,"resolve"=>SourceRole::Resolve,_=>return Err(denied())};let consumer_module=source_consumer_module(db,lifecycle,consumer,role)?;
 authorize_inner(db,lifecycle,consumer,&consumer_module,provider,module,service,"3.0.0",method,&if matches!(role,SourceRole::Resolve){vec!["services.call","source.use",role.permission()]}else{vec!["services.call",role.permission()]},runtime,Requirements::SourceBroker)
}
pub fn authorize_lyrics(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,provider:&Binding,module:&str,service:&str,method:&str,runtime:ProviderRuntime)->Result<Access>{
 let role=match method{"search"=>SourceRole::Search,"resolve"=>SourceRole::Lyrics,_=>return Err(denied())};let consumer_module=source_consumer_module(db,lifecycle,consumer,role)?;
 authorize_inner(db,lifecycle,consumer,&consumer_module,provider,module,service,"1.0.0",method,&["services.call",role.permission()],runtime,Requirements::SourceBroker)
}





pub fn authorize_covers(db:&impl crate::plugin_host::repository::Catalog,lifecycle:&Lifecycle,consumer:&Binding,provider:&Binding,module:&str,service:&str,runtime:ProviderRuntime)->Result<Access>{let consumer_module=source_consumer_module(db,lifecycle,consumer,SourceRole::Covers)?;authorize_inner(db,lifecycle,consumer,&consumer_module,provider,module,service,"1.0.0","resolve",&["services.call","sources.covers.read"],runtime,Requirements::SourceBroker)}

#[cfg(test)]
impl Access {
 pub fn file_operations_fixture(consumer_binding: Binding, lease: &std::sync::Arc<AtomicBool>) -> Self {
  Self { consumer: std::sync::Arc::downgrade(lease), provider: std::sync::Arc::downgrade(lease), gateway: None, resource: None,
     public_service: false, compiled_playback: false, compiled_download: false, consumer_binding, consumer_module: "fixture".into(),
     permissions: vec![], binding: Binding{plugin_id:"mono.file-operations-host-service".into(),instance_id:"fixture-provider".into(),revision:"fixture".into()},
     provider_module:"service".into(),service:"mono.file-operations-host-service".into(),method:"fixture".into(),runtime:ProviderRuntime::Rust }
 }
}
