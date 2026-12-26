use crate::{models::plugin_host::{HostError,Result},plugin_host::storage_files::StreamOptions};
use serde::Deserialize;
#[derive(Clone,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(super) struct Config {
    pub recording_enabled:bool,pub shutdown_ms:u64,pub max_write_queue:usize,
    pub max_file_bytes:u64,pub max_total_bytes:u64,pub retention_days:u32,pub timezone_offset_minutes:i32,
    #[serde(default)]pub event_schemas_json:String,#[serde(default="default_level")]pub minimum_severity:String,#[serde(default="default_attributes")]pub allowed_attributes_json:String,
}
fn default_level()->String{"info".into()}
fn default_attributes()->String{"[]".into()}
impl Config {
    pub fn stream(&self)->StreamOptions{StreamOptions{max_file_bytes:self.max_file_bytes,max_total_bytes:self.max_total_bytes,retention_days:self.retention_days,timezone_offset_minutes:self.timezone_offset_minutes}}
    pub fn validate(&self)->Result<()>{self.stream().validate()?;if !(1..=256).contains(&self.max_write_queue) || !(100..=10000).contains(&self.shutdown_ms){return Err(HostError::invalid("Invalid reporting configuration"));}Ok(())}
}
