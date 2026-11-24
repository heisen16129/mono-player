use crate::models::plugin_host::{HostError,Result};
use serde_json::Value;
use std::collections::BTreeMap;
#[derive(Clone)]
pub(crate) struct ReporterOptions {
    pub endpoint:String,pub headers:BTreeMap<String,String>,pub compression:String,pub timeout_ms:u64,
    pub resource:BTreeMap<String,Value>,pub scope:String,pub scope_version:String,
    pub max_records:usize,pub max_bytes:usize,pub max_record_bytes:usize,pub max_batch_records:usize,pub max_batch_bytes:usize,pub scheduled_delay_ms:u64,pub max_attempts:u32,
    pub on_diagnostic:std::sync::Arc<dyn Fn(&str)+Send+Sync>,
}
impl ReporterOptions {
    pub(crate) fn validate(&self)->Result<()>{
        let bad=||HostError::invalid("Invalid OTel channel options");
        let url=reqwest::Url::parse(&self.endpoint).map_err(|_|bad())?;
        if !matches!(url.scheme(),"http"|"https") || !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() || url.host_str().is_none(){return Err(bad());}
        if !matches!(self.compression.as_str(),"none"|"gzip") || !(100..=30000).contains(&self.timeout_ms) || !(1..=4096).contains(&self.max_records) || !(1024..=16*1024*1024).contains(&self.max_bytes) || !(1024..=1024*1024).contains(&self.max_record_bytes)
            || self.max_record_bytes>self.max_batch_bytes || self.max_batch_bytes>self.max_bytes || self.max_batch_records==0 || self.max_batch_records>self.max_records || !(1..=300000).contains(&self.scheduled_delay_ms) || !(1..=5).contains(&self.max_attempts) || self.scope.is_empty() || self.scope.len()>128 || self.scope_version.len()>64 || self.resource.len()>32 || self.headers.len()>16 {return Err(bad());}
        for(key,value)in &self.resource{if key.is_empty() || key.len()>128 || !(value.is_string()||value.is_boolean()||value.as_f64().is_some_and(f64::is_finite)) || value.as_str().is_some_and(|text|text.len()>4096){return Err(bad());}}
        for(key,value)in &self.headers{
            let name=reqwest::header::HeaderName::from_bytes(key.as_bytes()).map_err(|_|bad())?;
            if matches!(name.as_str(),"host"|"content-type"|"content-encoding"|"content-length"|"transfer-encoding"|"connection"|"upgrade") || value.len()>8192 || reqwest::header::HeaderValue::from_str(value).is_err(){return Err(bad());}
        }Ok(())
    }
}
