pub type StoredPackageRow=(String,String,String,String,u32,String);

#[derive(Clone)]
pub struct PackageKey {pub id:String,pub revision:String}
pub struct PackageAuthorization {pub key:PackageKey,pub grants:Vec<String>}

pub struct PackageInstall {pub manifest:crate::models::plugin_host::Manifest,pub revision:String,pub trust:crate::identity::Trust,pub preserve_same:bool}

pub type StoredCatalog=Vec<(String,StoredPackageRow)>;
