use super::super::{gateway::Binding, remote::access::Access};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde_json::{json, Value};
use std::{collections::BTreeMap, time::{Duration, Instant}};
struct Selection { access: Access, canceled: bool, result: Option<Result<Option<Vec<String>>>>, touched: Instant }
#[derive(Default)]
pub(crate) struct Selections { entries: BTreeMap<String, Selection> }
fn missing() -> HostError { HostError::new(ErrorCode::NotFound, "Selection not found for this caller") }
fn owner(entry: &Selection, binding: &Binding) -> bool {
    let original = &entry.access.consumer_binding;
    original.plugin_id == binding.plugin_id && original.instance_id == binding.instance_id && original.revision == binding.revision && entry.access.check().is_ok()
}
impl Selections {
    pub(super) fn begin(&mut self, access: Access) -> Result<String> {
        self.entries.retain(|_, entry| entry.result.is_none() || (entry.access.check().is_ok() && entry.touched.elapsed() < Duration::from_secs(300)));
        if self.entries.len() >= 16 || self.entries.values().any(|entry| entry.result.is_none()) { return Err(HostError::new(ErrorCode::Conflict, "A native file selection is already open")); }
        access.check()?;
        let id = uuid::Uuid::new_v4().to_string();
        self.entries.insert(id.clone(), Selection { access, canceled: false, result: None, touched: Instant::now() }); Ok(id)
    }
    pub(super) fn finish(&mut self, id: &str, result: Result<Option<Vec<String>>>) {
        let Some(entry) = self.entries.get_mut(id) else { return; };
        if entry.canceled || entry.access.check().is_err() { self.entries.remove(id); return; }
        entry.result = Some(result); entry.touched = Instant::now();
    }
    pub(super) fn read(&mut self, id: &str, binding: &Binding) -> Result<Value> {
        let entry = self.entries.get(id).filter(|entry| owner(entry, binding) && !entry.canceled && (entry.result.is_none() || entry.touched.elapsed() < Duration::from_secs(300))).ok_or_else(missing)?;
        if entry.result.is_none() { return Ok(json!({"done":false,"paths":null})); }
        let result = self.entries.remove(id).unwrap().result.unwrap()?;
        Ok(json!({"done":true,"paths":result}))
    }
    pub(super) fn cancel(&mut self, id: &str, binding: &Binding) -> Result<()> {
        let Some(entry) = self.entries.get_mut(id) else { return Ok(()); };
        if !owner(entry, binding) { return Err(missing()); }
        if entry.result.is_some() { self.entries.remove(id); }
        else { entry.canceled = true; }
        // An active native dialog retains its slot until the OS completion callback.
        Ok(())
    }
}
