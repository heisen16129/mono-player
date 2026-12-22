pub(crate) mod operations;
use super::manifest::Trust;

use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Manifest, Result};
use rusqlite::{params,Connection};

mod schema;
mod builtin_manifests;
pub(crate) mod package;
pub(crate) fn initialize(db:&mut Connection)->Result<()> { schema::initialize(db)?;builtin_manifests::refresh(db)?;builtin_manifests::retire_html_runtime(db) }

fn database_error(_: rusqlite::Error) -> HostError {
    HostError::new(ErrorCode::Internal, "Plugin storage operation failed")
}

fn trust_name(trust: Trust) -> &'static str {
    match trust {
        Trust::Builtin => "builtin",
        Trust::TrustedExternal => "trusted-external",
        Trust::Untrusted => "untrusted",
    }
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Package {
    pub manifest: Manifest,
    pub trust:Trust,
    pub revision: String,
    pub desired: DesiredState,
    pub data_version: u32,
    pub grants: Vec<String>,
}

mod catalog;
pub(crate) use catalog::Catalog;
pub(crate) fn get(db:&impl Catalog,id:&str)->Result<Option<Package>>{db.package(id)}

pub(crate) fn install(db:&impl Catalog,manifest:&Manifest,revision:&str,trust:Trust)->Result<()>{db.install(manifest,revision,trust)}
pub(crate) fn authorize(db:&impl Catalog,id:&str,revision:&str,grants:&[String])->Result<()>{db.authorize(id,revision,grants)}

pub(crate) fn restore_builtin_configuration(db:&impl Catalog)->Result<()>{db.restore()}

