//! Package management metadata; file publication and runtime mounting stay outside transactions.
use crate::{models::{plugin_host::{ErrorCode,HostError,Result},sqlite_domain::{DomainOperation,OperationDeclaration,OperationMode,DomainId,TableId,Owner,PackageKey,PackageAuthorization,PackageInstall}},plugin_host::{repository::Package,storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}}};
use rusqlite::params;
struct List;
impl DomainOperation for List{
 type Input=();type Output=Vec<Package>;
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"packageCatalog.list",domains:&[DomainId::PluginCatalog],reads:&[TableId::Packages],writes:&[],mode:OperationMode::ReadOnly};
 fn validate(_: &())->Result<()>{Ok(())}
}
impl Adapter for List{
 fn execute(session:&Session<'_>,_:())->Result<Self::Output>{
  let rows=session.query("SELECT manifest,revision,trust,desired,data_version,grants FROM plugin_host_packages ORDER BY id",[],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?)))?;
  Ok(crate::plugin_host::repository::package::decode_list(rows))
 }
}
fn current(session:&Session<'_>,key:&PackageKey)->Result<Package>{
 let package=super::packages::get(session,&key.id)?.ok_or_else(||HostError::new(ErrorCode::NotFound,"Plugin is not installed"))?;
 if package.revision!=key.revision{return Err(HostError::new(ErrorCode::Conflict,"Plugin revision changed"));}Ok(package)
}
struct Authorize;
impl DomainOperation for Authorize{
 type Input=PackageAuthorization;type Output=();
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"packageCatalog.authorize",domains:&[DomainId::PluginCatalog],reads:&[TableId::Packages],writes:&[TableId::Packages],mode:OperationMode::WriteTransaction};
 fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Authorize{
 fn execute(session:&Session<'_>,input:PackageAuthorization)->Result<()>{
  let package=current(session,&input.key)?;
  if package.data_version!=package.manifest.data_version{return Err(HostError::new(ErrorCode::Conflict,"Plugin data migration must complete before activation"));}
  if input.grants.iter().any(|grant|!package.manifest.permissions.contains(grant)){return Err(HostError::new(ErrorCode::PermissionDenied,"Undeclared permission"));}
  let grants=serde_json::to_string(&input.grants).map_err(|_|HostError::invalid("Invalid grants"))?;
  session.execute("UPDATE plugin_host_packages SET grants=?1,desired='enabled' WHERE id=?2 AND revision=?3",params![grants,input.key.id,input.key.revision])?;Ok(())
 }
}
struct Disable;
impl DomainOperation for Disable{
 type Input=PackageKey;type Output=();
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"packageCatalog.disable",domains:&[DomainId::PluginCatalog],reads:&[TableId::Packages],writes:&[TableId::Packages],mode:OperationMode::WriteTransaction};
 fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Disable{
 fn execute(session:&Session<'_>,key:PackageKey)->Result<()>{current(session,&key)?;session.execute("UPDATE plugin_host_packages SET desired='disabled',grants='[]' WHERE id=?1 AND revision=?2",params![key.id,key.revision])?;Ok(())}
}
pub(crate) fn list(engine:&Domains,control:&Control)->Result<Vec<Package>>{engine.run::<List>(Owner::Host,(),control)}
// The caller keeps the lifecycle lock through commit; never queue while holding it.
pub(crate) fn authorize(engine:&Domains,input:PackageAuthorization,control:&Control)->Result<()>{engine.run_immediate::<Authorize>(Owner::Host,input,control)}
pub(crate) fn disable(engine:&Domains,key:PackageKey,control:&Control)->Result<()>{engine.run_immediate::<Disable>(Owner::Host,key,control)}
struct Install;
impl DomainOperation for Install{
 type Input=PackageInstall;type Output=();
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"packageCatalog.install",domains:&[DomainId::PluginCatalog],reads:&[TableId::Packages,TableId::RetainedData],writes:&[TableId::Packages],mode:OperationMode::WriteTransaction};
 fn validate(input:&Self::Input)->Result<()>{
  crate::plugin_host::manifest::validate(&input.manifest,input.trust,env!("CARGO_PKG_VERSION"))?;
  if input.revision.len()!=64 || !input.revision.bytes().all(|c|c.is_ascii_hexdigit()){return Err(HostError::invalid("Invalid package revision"));}Ok(())
 }
}
impl Adapter for Install{
 fn execute(session:&Session<'_>,input:PackageInstall)->Result<()>{
  if input.preserve_same && session.optional("SELECT revision FROM plugin_host_packages WHERE id=?1",[&input.manifest.id],|row|row.get::<_,String>(0))?.is_some_and(|revision|revision==input.revision){return Ok(());}
  let data_version=session.query("SELECT data_version FROM plugin_host_retained_data WHERE id=?1",[&input.manifest.id],|row|row.get::<_,u32>(0))?.into_iter().next().unwrap_or(input.manifest.data_version);
  let previous=session.optional("SELECT manifest,revision,trust,desired,data_version,grants FROM plugin_host_packages WHERE id=?1",[&input.manifest.id],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?)))?;
  let previous=crate::plugin_host::repository::package::decode_list(previous.into_iter().collect()).pop();
  let retained=retained_node_grants(previous.as_ref(),&input.manifest,input.trust,data_version);
  let desired=if retained.is_some(){"enabled"}else{"disabled"};
  let grants=serde_json::to_string(&retained.unwrap_or_default()).map_err(|_|HostError::invalid("Invalid grants"))?;
  let manifest=serde_json::to_string(&input.manifest).map_err(|_|HostError::invalid("Invalid manifest"))?;
  let trust=match input.trust{crate::plugin_host::manifest::Trust::Builtin=>"builtin",crate::plugin_host::manifest::Trust::TrustedExternal=>"trusted-external",crate::plugin_host::manifest::Trust::Untrusted=>"untrusted"};
  session.execute("INSERT INTO plugin_host_packages(id,manifest,revision,trust,desired,data_version,grants) VALUES(?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(id) DO UPDATE SET manifest=excluded.manifest,revision=excluded.revision,trust=excluded.trust,desired=excluded.desired,grants=excluded.grants",params![input.manifest.id,manifest,input.revision,trust,desired,data_version,grants])?;Ok(())
 }
}
fn retained_node_grants(previous:Option<&Package>,next:&crate::models::plugin_host::Manifest,trust:crate::plugin_host::manifest::Trust,data_version:u32)->Option<Vec<String>>{
 use crate::models::plugin_host::{DesiredState,Runtime};
 let previous=previous?;
 if previous.desired!=DesiredState::Enabled || previous.trust!=trust || previous.data_version!=data_version || data_version!=next.data_version
  || !previous.manifest.modules.iter().any(|module|module.runtime==Runtime::Node) || !next.modules.iter().any(|module|module.runtime==Runtime::Node)
  || next.permissions.iter().any(|permission|!previous.manifest.permissions.contains(permission)){return None;}
 Some(previous.grants.iter().filter(|grant|next.permissions.contains(grant)).cloned().collect())
}

#[cfg(test)]
mod node_update_tests {
 use super::*;
 use crate::{models::plugin_host::DesiredState,plugin_host::manifest::Trust};
 fn enabled()->Package{
  let manifest:crate::models::plugin_host::Manifest=serde_json::from_str(include_str!("../../../../../plugins/miot/manifest.json")).unwrap();
  Package{grants:manifest.permissions.clone(),data_version:manifest.data_version,manifest,trust:Trust::Untrusted,revision:"old-revision".into(),desired:DesiredState::Enabled}
 }
 #[test]
 fn node_update_retains_enablement_and_only_declared_grants(){
  let previous=enabled();let mut next=previous.manifest.clone();next.version="2.1.14".into();next.permissions.retain(|permission|permission!="storage.write");
  let grants=retained_node_grants(Some(&previous),&next,Trust::Untrusted,previous.data_version).unwrap();
  assert_eq!(grants,next.permissions);assert!(!grants.contains(&"storage.write".into()));
  let mut previous=previous;previous.grants.retain(|permission|permission!="config.read");
  let grants=retained_node_grants(Some(&previous),&next,Trust::Untrusted,previous.data_version).unwrap();
  assert!(!grants.contains(&"config.read".into()));
 }
 #[test]
 fn new_permissions_disabled_packages_and_data_changes_require_authorization(){
  let mut previous=enabled();let mut next=previous.manifest.clone();
  assert!(retained_node_grants(None,&next,Trust::Untrusted,previous.data_version).is_none());
  next.permissions.push("new.permission".into());assert!(retained_node_grants(Some(&previous),&next,Trust::Untrusted,previous.data_version).is_none());
  next=previous.manifest.clone();next.data_version+=1;assert!(retained_node_grants(Some(&previous),&next,Trust::Untrusted,previous.data_version).is_none());
  next=previous.manifest.clone();previous.desired=DesiredState::Disabled;assert!(retained_node_grants(Some(&previous),&next,Trust::Untrusted,previous.data_version).is_none());
 }
}
pub(crate) fn install(domains:&Domains,input:PackageInstall,control:&Control)->Result<()>{domains.run_immediate::<Install>(Owner::Host,input,control)}
struct Get;
impl DomainOperation for Get{
 type Input=String;type Output=Option<Package>;
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"packageCatalog.get",domains:&[DomainId::PluginCatalog],reads:&[TableId::Packages],writes:&[],mode:OperationMode::ReadOnly};
 fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for Get{fn execute(session:&Session<'_>,id:String)->Result<Self::Output>{super::packages::get(session,&id)}}
// Authorization reads share the connection with business work; wait within the caller deadline.
// These adapters execute SQL only and never acquire lifecycle/history locks.
pub(crate) fn get(domains:&Domains,id:&str,control:&Control)->Result<Option<Package>>{domains.run::<Get>(Owner::Host,id.into(),control)}
/// Startup preparation runs outside lifecycle locks and may wait within its deadline.
pub(crate) fn get_wait(domains:&Domains,id:&str,control:&Control)->Result<Option<Package>>{domains.run::<Get>(Owner::Host,id.into(),control)}
struct Forget;
impl DomainOperation for Forget{
 type Input=PackageKey;type Output=();
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"packageCatalog.forget",domains:&[DomainId::PluginCatalog],reads:&[TableId::Packages,TableId::RetainedData],writes:&[TableId::Packages,TableId::RetainedData],mode:OperationMode::WriteTransaction};
 fn validate(key:&PackageKey)->Result<()>{if key.id.starts_with("mono."){return Err(HostError::new(ErrorCode::PermissionDenied,"Compiled builtins cannot be uninstalled"));}Ok(())}
}
impl Adapter for Forget{
 fn execute(session:&Session<'_>,key:PackageKey)->Result<()>{
  let package=current(session,&key)?;
  session.execute("INSERT INTO plugin_host_retained_data(id,data_version) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET data_version=excluded.data_version",params![key.id,package.data_version])?;
  if session.execute("DELETE FROM plugin_host_packages WHERE id=?1 AND revision=?2 AND trust!='builtin'",params![key.id,key.revision])?!=1{return Err(HostError::new(ErrorCode::Conflict,"Installed package changed"));}Ok(())
 }
}
pub(crate) fn forget(domains:&Domains,key:PackageKey,control:&Control)->Result<()>{domains.run_immediate::<Forget>(Owner::Host,key,control)}
struct Snapshot;
impl DomainOperation for Snapshot{
 type Input=();type Output=crate::models::sqlite_domain::StoredCatalog;
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"packageCatalog.snapshot",domains:&[DomainId::PluginCatalog],reads:&[TableId::Packages],writes:&[],mode:OperationMode::ReadOnly};
 fn validate(_: &())->Result<()>{Ok(())}
}
impl Adapter for Snapshot{
 fn execute(session:&Session<'_>,_:())->Result<Self::Output>{session.query("SELECT id,manifest,revision,trust,desired,data_version,grants FROM plugin_host_packages ORDER BY id",[],|row|Ok((row.get(0)?,(row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?,row.get(6)?))))}
}
pub(crate) fn snapshot(domains:&Domains,control:&Control)->Result<crate::models::sqlite_domain::StoredCatalog>{domains.run::<Snapshot>(Owner::Host,(),control)}
struct Batch<F,T>(std::marker::PhantomData<(F,T)>);
impl<F,T> DomainOperation for Batch<F,T> where F:FnOnce(&Session<'_>)->Result<T>{
 type Input=F;type Output=T;
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"packageCatalog.assembly",domains:&[DomainId::PluginCatalog,DomainId::PluginConfig],reads:&[TableId::Packages,TableId::RetainedData,TableId::Config],writes:&[TableId::Packages,TableId::RetainedData],mode:OperationMode::WriteTransaction};
 fn validate(_: &F)->Result<()>{Ok(())}
}
impl<F,T> Adapter for Batch<F,T> where F:FnOnce(&Session<'_>)->Result<T>{fn execute(session:&Session<'_>,operation:F)->Result<T>{operation(session)}}
pub(crate) fn batch<F,T>(domains:&Domains,operation:F,control:&Control)->Result<T> where F:FnOnce(&Session<'_>)->Result<T>{domains.run_immediate::<Batch<F,T>>(Owner::Host,operation,control)}
struct Restore;
impl DomainOperation for Restore{
 type Input=();type Output=();
 const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"packageCatalog.restoreBuiltins",domains:&[DomainId::PluginCatalog],reads:&[TableId::Packages],writes:&[TableId::Packages],mode:OperationMode::WriteTransaction};
 fn validate(_: &())->Result<()>{Ok(())}
}
impl Adapter for Restore{fn execute(session:&Session<'_>,_:())->Result<()>{use crate::plugin_host::repository::Catalog;session.restore()}}
pub(crate) fn restore(domains:&Domains,control:&Control)->Result<()>{domains.run_immediate::<Restore>(Owner::Host,(),control)}





