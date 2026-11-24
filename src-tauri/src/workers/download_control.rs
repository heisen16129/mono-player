use std::{collections::HashMap, sync::{Arc, Mutex, Condvar}};

#[derive(Default)]
pub(super) struct Control { state: Mutex<String>, changed: Condvar }
impl Control {
    pub(super) fn set(&self, action: &str) {
        if let Ok(mut state) = self.state.lock() { if state.as_str()!="cancel"{*state = action.into();} self.changed.notify_all(); }
    }
    pub(super) fn wait(&self) -> Result<(), String> {
        let mut state = self.state.lock().map_err(|e| e.to_string())?;
        while state.as_str() == "pause" { state = self.changed.wait(state).map_err(|e| e.to_string())?; }
        if state.as_str() == "cancel" { return Err("下载已取消".into()); }
        Ok(())
    }
}
#[derive(Default)]
pub(super) struct Controls(Mutex<HashMap<String, Arc<Control>>>);
impl Controls {
    pub(super) fn get(&self, id: &str) -> Arc<Control> { self.0.lock().unwrap().entry(id.into()).or_default().clone() }
    pub(super) fn remove(&self, id: &str) { self.0.lock().unwrap().remove(id); }
    pub(super) fn set_existing(&self,id:&str,action:&str)->bool {
        let control=self.0.lock().unwrap().get(id).cloned();
        if let Some(control)=control {control.set(action);true}else{false}
    }
}


