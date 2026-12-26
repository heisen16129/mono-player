//! Host-owned presentation snapshot. Only authorized native dispatch mutates it.
use crate::models::plugin_host::desktop_presentation::{Content,Clock};
use std::sync::{Arc,Mutex};

#[derive(Debug)]
pub struct Snapshot {pub version:String,pub content:Arc<Content>,pub clock:Option<Clock>}
#[derive(Debug,Default)]
pub struct Presentation(pub Mutex<Option<Snapshot>>);
impl Presentation {pub fn clear(&self){if let Ok(mut state)=self.0.lock(){*state=None;}}}
