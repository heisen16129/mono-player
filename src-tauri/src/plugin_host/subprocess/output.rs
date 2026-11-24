use super::spec::{invalid, Fault, Result, MAX_CHUNK_BYTES, MAX_OFFSET};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::collections::VecDeque;

/// Independent, non-consuming readers over the retained tail of a byte stream.
pub(super) struct Output {
    bytes: VecDeque<u8>,
    capacity: usize,
    total: u64,
    eof: bool,
}











#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct Read {
    pub offset: u64,
    pub retained_from: u64,
    pub next_offset: u64,
    pub total_bytes: u64,
    pub lossy: bool,
    pub eof: bool,
    pub data_base64: String,
}
impl Output {
    pub(super) fn new(capacity: usize) -> Self { Self { bytes: VecDeque::new(), capacity, total: 0, eof: false } }
    pub(super) fn append(&mut self, data: &[u8]) -> Result<()> {
        if self.eof { return Err(invalid("Output is already closed")); }
        let total = self.total.checked_add(data.len() as u64).filter(|v|*v<=MAX_OFFSET)
            .ok_or(Fault { reason:"quota-exceeded", message:"Output offset exceeds JSON precision" })?;
        if data.len() >= self.capacity {
            self.bytes.clear();
            self.bytes.extend(&data[data.len()-self.capacity..]);
        } else {
            let remove = (self.bytes.len()+data.len()).saturating_sub(self.capacity);
            self.bytes.drain(..remove);
            self.bytes.extend(data);
        }
        self.total = total;
        Ok(())
    }
    pub(super) fn finish(&mut self) { self.eof = true; }
    pub(super) fn stats(&self) -> serde_json::Value {
        serde_json::json!({"mode":"collect","totalBytes":self.total,"retainedFrom":self.total-self.bytes.len() as u64,"eof":self.eof})
    }
    pub(super) fn read(&self, requested: u64, max_read_bytes: usize) -> Result<Read> {
        if !(1..=MAX_CHUNK_BYTES).contains(&max_read_bytes) || requested > self.total {
            return Err(invalid("Invalid output read range"));
        }
        let retained_from = self.total-self.bytes.len() as u64;
        let offset = requested.max(retained_from);
        let bytes: Vec<_> = self.bytes.iter().skip((offset-retained_from) as usize).take(max_read_bytes).copied().collect();
        Ok(Read { offset, retained_from, next_offset:offset+bytes.len() as u64, total_bytes:self.total,
            lossy:requested<retained_from, eof:self.eof, data_base64:STANDARD.encode(bytes) })
    }
}
