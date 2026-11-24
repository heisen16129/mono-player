pub(crate) type StoredPackageRow=(String,String,String,String,u32,String);

#[derive(Clone)]
pub(crate) struct PackageKey {pub id:String,pub revision:String}
pub(crate) struct PackageAuthorization {pub key:PackageKey,pub grants:Vec<String>}

pub(crate) struct PackageInstall {pub manifest:crate::models::plugin_host::Manifest,pub revision:String,pub trust:crate::plugin_host::manifest::Trust,pub preserve_same:bool}

pub(crate) type StoredCatalog=Vec<(String,StoredPackageRow)>;
