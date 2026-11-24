use super::*;
use crate::{models::sqlite_domain::{PackageInstall,PackageKey,PackageAuthorization},plugin_host::{storage::{domain::{Domains,package_catalog},sqlite::{Session,Control}},requests::Deadline}};
fn control()->Control{Control::new(Deadline::after(std::time::Duration::from_secs(5)))}
pub(crate) trait Catalog {
 fn package(&self,id:&str)->Result<Option<Package>>;
 
 fn install(&self,manifest:&Manifest,revision:&str,trust:Trust)->Result<()>;
 fn authorize(&self,id:&str,revision:&str,grants:&[String])->Result<()>;
 
 fn restore(&self)->Result<()>;
 fn configuration(&self,id:&str,revision:&str)->Result<crate::models::plugin_host::config::ConfigSnapshot>;
 fn batch<T>(&self,operation:impl FnOnce(&Session<'_>)->Result<T>)->Result<T>;
}
impl Catalog for Domains {
 fn package(&self,id:&str)->Result<Option<Package>>{package_catalog::get(self,id,&control())}
 
 fn install(&self,manifest:&Manifest,revision:&str,trust:Trust)->Result<()>{package_catalog::install(self,PackageInstall{manifest:manifest.clone(),revision:revision.into(),trust,preserve_same:false},&control())}
 fn authorize(&self,id:&str,revision:&str,grants:&[String])->Result<()>{package_catalog::authorize(self,PackageAuthorization{key:PackageKey{id:id.into(),revision:revision.into()},grants:grants.into()},&control())}
 
 fn restore(&self)->Result<()>{package_catalog::restore(self,&control())}
 fn configuration(&self,id:&str,revision:&str)->Result<crate::models::plugin_host::config::ConfigSnapshot>{crate::plugin_host::storage::domain::config::read(self,crate::models::plugin_host::config::ConfigKey{id:id.into(),package_revision:revision.into()},&control())}
 fn batch<T>(&self,operation:impl FnOnce(&Session<'_>)->Result<T>)->Result<T>{package_catalog::batch(self,operation,&control())}
}
// Fixture construction and assertions reuse the formal scoped metadata implementation.

impl Catalog for Session<'_> {
 fn package(&self,id:&str)->Result<Option<Package>>{let row=self.optional("SELECT manifest,revision,trust,desired,data_version,grants FROM plugin_host_packages WHERE id=?1",[id],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?)))?;row.map(package::decode).transpose()}
 
 fn install(&self,manifest:&Manifest,revision:&str,trust:Trust)->Result<()>{
  crate::plugin_host::manifest::validate(manifest,trust,env!("CARGO_PKG_VERSION"))?;if revision.len()!=64 || !revision.bytes().all(|byte|byte.is_ascii_hexdigit()){return Err(HostError::invalid("Invalid package revision"));}
  let data_version=self.optional("SELECT data_version FROM plugin_host_retained_data WHERE id=?1",[&manifest.id],|row|row.get::<_,u32>(0))?.unwrap_or(manifest.data_version);
  let raw=serde_json::to_string(manifest).map_err(|_|HostError::invalid("Invalid manifest"))?;
  self.execute("INSERT INTO plugin_host_packages(id,manifest,revision,trust,desired,data_version,grants) VALUES(?1,?2,?3,?4,'disabled',?5,'[]') ON CONFLICT(id) DO UPDATE SET manifest=excluded.manifest,revision=excluded.revision,trust=excluded.trust,desired='disabled',grants='[]'",params![manifest.id,raw,revision,trust_name(trust),data_version])?;Ok(())
 }
 fn authorize(&self,id:&str,revision:&str,grants:&[String])->Result<()>{
  let package=self.package(id)?.ok_or_else(||HostError::new(ErrorCode::NotFound,"Plugin is not installed"))?;
  if package.revision!=revision{return Err(HostError::new(ErrorCode::Conflict,"Plugin revision changed"));}
  if package.data_version!=package.manifest.data_version{return Err(HostError::new(ErrorCode::Conflict,"Plugin data migration must complete before activation"));}
  if grants.iter().any(|grant|!package.manifest.permissions.contains(grant)){return Err(HostError::new(ErrorCode::PermissionDenied,"Undeclared permission"));}
  let raw=serde_json::to_string(grants).map_err(|_|HostError::invalid("Invalid grants"))?;self.execute("UPDATE plugin_host_packages SET grants=?1,desired='enabled' WHERE id=?2 AND revision=?3",params![raw,id,revision])?;Ok(())
 }
 
 fn configuration(&self,id:&str,revision:&str)->Result<crate::models::plugin_host::config::ConfigSnapshot>{crate::plugin_host::storage::domain::config::read_session(self,crate::models::plugin_host::config::ConfigKey{id:id.into(),package_revision:revision.into()})}
 fn restore(&self)->Result<()>{self.execute("UPDATE plugin_host_packages SET desired='enabled' WHERE trust='builtin'",[])?;Ok(())}
 fn batch<T>(&self,operation:impl FnOnce(&Session<'_>)->Result<T>)->Result<T>{operation(self)}
}
