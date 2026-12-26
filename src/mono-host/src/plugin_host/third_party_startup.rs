use std::sync::Mutex;
#[derive(Default)]
struct Status {
    started: bool,
    running: bool,
    pending: bool,
    closing: bool,
}

impl Status {
    fn request(&mut self, catalog_changed: bool) -> bool {
        if self.closing || (self.started && !catalog_changed) { return false; }
        if self.running {
            self.pending = true;
            return false;
        }
        self.started = true;
        self.running = true;
        true
    }

    fn next_pass(&mut self) -> bool {
        if !self.closing && std::mem::take(&mut self.pending) { return true; }
        self.running = false;
        false
    }
}

#[derive(Default)]
pub struct Startup(Mutex<Status>);

impl Startup {
    pub fn request(&self,changed:bool)->bool { self.0.lock().is_ok_and(|mut s|s.request(changed)) }
    pub fn next_pass(&self)->bool { self.0.lock().is_ok_and(|mut s|s.next_pass()) }
    pub fn close(&self){if let Ok(mut s)=self.0.lock(){s.closing=true;}}
    pub fn is_closing(&self) -> bool {
        self.0.lock().map_or(true, |status| status.closing)
    }
}


use super::{commands::HostState, host_js, js_runtime, runtime_entries};
use crate::context::HostContext as AppHandle;

pub fn schedule(app: &AppHandle, catalog_changed: bool) {
    let host = app.state::<HostState>();
    if !host.third_party_startup.request(catalog_changed) { return; }

    let app = app.clone();
    crate::runtime::spawn_blocking(move || {
        let host = app.state::<HostState>();
        loop {
            if host.third_party_startup.is_closing() { break; }
            prepare_host_js(&app, &host);
            super::sources_remote::notify_availability(&app);
            if !host.third_party_startup.is_closing() {
                runtime_entries::changed(&app);
            }
            if !host.third_party_startup.next_pass() { break; }
        }
    });
}

pub fn prepare_host_js(_app: &AppHandle, host: &HostState) {
    let Ok(_package_change)=host.package_changes.lock() else {return};
    let enabled = host.lifecycle.lock().is_ok_and(|life| js_runtime::lifecycle::lease(&life).is_ok());
    if enabled {
        if let Some(db) = &host.domains {
            if let Err(error) = host_js::ensure_registered(&host.core,db) {
                eprintln!("[plugin-host] Host JS preparation failed: {:?}: {}", error.code, error.message);
            }
        }
    }
}

pub fn close(host: &HostState) {
    host.third_party_startup.close();
}
