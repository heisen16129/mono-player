use crate::models::plugin_host::{HostError,Result};
use base64::{Engine,engine::general_purpose::STANDARD};
use serde_json::{json,Value};

#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Frame { sequence:u64,sample_rate:u32,channels:u16,samples:Vec<f32> }

pub(super) fn encode(value:&Value)->Result<Value>{
    let frame:Frame=serde_json::from_value(value.clone()).map_err(|_|HostError::invalid("Invalid audio frame"))?;
    if frame.sequence>9_007_199_254_740_991 || frame.samples.len()>2048 || frame.samples.iter().any(|sample|!sample.is_finite())
        || (!frame.samples.is_empty() && (frame.sample_rate==0 || frame.channels==0)) {
        return Err(HostError::invalid("Invalid audio frame"));
    }
    let bytes:Vec<u8>=frame.samples.iter().flat_map(|sample|sample.to_le_bytes()).collect();
    Ok(json!({"sequence":frame.sequence,"sampleRate":frame.sample_rate,"channels":frame.channels,"samplesF32Le":STANDARD.encode(bytes)}))
}
