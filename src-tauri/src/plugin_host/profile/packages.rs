//! Detached admission view. Production snapshots come only from the storage-domain service.
use crate::{models::{plugin_host::Result,sqlite_domain::{StoredPackageRow,StoredCatalog}},plugin_host::{repository::{self,Package},storage::{domain::{Domains,package_catalog},sqlite::Control},requests::Deadline}};
use std::{collections::BTreeMap,time::Duration};
#[derive(Clone)]
pub(crate) struct CatalogSnapshot {packages:BTreeMap<String,StoredPackageRow>}
impl CatalogSnapshot {
 // Decode only selected entries: unrelated broken package metadata must not block a profile.
 pub(crate) fn get(&self,id:&str)->Result<Option<Package>>{self.packages.get(id).cloned().map(repository::package::decode).transpose()}
 pub(crate) fn from_rows(packages:StoredCatalog)->Self{Self{packages:packages.into_iter().collect()}}
}
pub(crate) trait CatalogSource {fn snapshot(&self)->Result<CatalogSnapshot>;}
impl CatalogSource for Domains {
 fn snapshot(&self)->Result<CatalogSnapshot>{Ok(CatalogSnapshot::from_rows(package_catalog::snapshot(self,&Control::new(Deadline::after(Duration::from_secs(5))))?))}
}
impl CatalogSource for CatalogSnapshot{fn snapshot(&self)->Result<CatalogSnapshot>{Ok(self.clone())}}



