use super::Kind;
use crate::{models::plugin_host::{HostError,Result},plugin_host::{otel::ReporterOptions,storage_files::StreamOptions}};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::BTreeMap,sync::Arc};
#[derive(Clone,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(super) struct Config {
    pub recording_enabled:bool,pub reporting_enabled:bool,pub endpoint:String,pub compression:String,pub timeout_ms:u64,pub shutdown_ms:u64,pub max_attempts:u32,
    pub max_queue_records:usize,pub max_queue_bytes:usize,pub max_record_bytes:usize,pub max_batch_records:usize,pub max_batch_bytes:usize,pub scheduled_delay_ms:u64,pub max_write_queue:usize,
    pub max_file_bytes:u64,pub max_total_bytes:u64,pub retention_days:u32,pub timezone_offset_minutes:i32,
    #[serde(default)]pub event_schemas_json:String,#[serde(default="default_level")]pub minimum_severity:String,#[serde(default="default_attributes")]pub allowed_attributes_json:String,
}
fn default_level()->String{"info".into()}
fn default_attributes()->String{"[]".into()}
impl Config {
    pub fn stream(&self)->StreamOptions{StreamOptions{max_file_bytes:self.max_file_bytes,max_total_bytes:self.max_total_bytes,retention_days:self.retention_days,timezone_offset_minutes:self.timezone_offset_minutes}}
    pub fn validate(&self)->Result<()>{self.stream().validate()?;if !(1..=256).contains(&self.max_write_queue) || !(100..=10000).contains(&self.shutdown_ms){return Err(HostError::invalid("Invalid reporting configuration"));}Ok(())}
    pub fn reporter(&self,kind:Kind)->Result<ReporterOptions>{
        // Authentication is host deployment input, never an RPC field or readable plugin setting.
        let headers=match std::env::var(kind.headers_env()){
            Ok(value)=>serde_json::from_str::<BTreeMap<String,String>>(&value).map_err(|_|HostError::invalid("Invalid host telemetry headers"))?,
            Err(std::env::VarError::NotPresent)=>BTreeMap::new(),Err(_)=>return Err(HostError::invalid("Invalid host telemetry headers")),
        };
        let options=ReporterOptions{endpoint:self.endpoint.clone(),headers,compression:self.compression.clone(),timeout_ms:self.timeout_ms,resource:[("service.name".into(),Value::String("mono-player".into())),("service.version".into(),Value::String(env!("CARGO_PKG_VERSION").into()))].into(),scope:kind.plugin().into(),scope_version:env!("CARGO_PKG_VERSION").into(),max_records:self.max_queue_records,max_bytes:self.max_queue_bytes,max_record_bytes:self.max_record_bytes,max_batch_records:self.max_batch_records,max_batch_bytes:self.max_batch_bytes,scheduled_delay_ms:self.scheduled_delay_ms,max_attempts:self.max_attempts,on_diagnostic:Arc::new(move|code|eprintln!("[{}] {code}",kind.plugin()))};
        options.validate()?;Ok(options)
    }
}
