mod schema;
mod store;
pub(crate) mod runtime;
pub(crate) use schema::validate_schema;
pub(crate) use store::{snapshot,MAX_REVISION};


pub(crate) use schema::validate_value;
use crate::models::plugin_host::HostError;

use serde::Deserialize;
use serde_json::Value;

fn invalid() -> HostError { HostError::invalid("Invalid plugin configuration") }

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Empty {}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Update { package_revision:String, revision:u64, value:Value }




