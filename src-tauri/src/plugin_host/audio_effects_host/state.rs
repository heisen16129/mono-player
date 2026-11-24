use super::super::remote::access::Access;
use serde::{Deserialize,Serialize};
use std::collections::BTreeMap;
#[derive(Clone,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Preferences {pub enabled:bool,pub selected_id:Option<String>}
impl Default for Preferences {fn default()->Self{Self{enabled:true,selected_id:None}}}
#[derive(Clone)]
pub(crate) struct Registration {pub name:String,pub access:Access}
#[derive(Clone,Default)]
pub(crate) struct State {
    pub preferences:Preferences,
    pub owner:Option<Access>,
    pub processors:BTreeMap<String,Registration>,
}
impl State {
    pub fn select(&mut self,id:&str)->Result<(),String>{
        if !self.processors.get(id).is_some_and(|entry|entry.access.check().is_ok()){return Err("Processor is not registered".into());}
        self.preferences.selected_id=Some(id.into());Ok(())
    }
    pub fn target(&self)->Option<&str>{
        if !self.preferences.enabled||!self.owner.as_ref().is_some_and(|owner|owner.check().is_ok()){return None;}
        self.preferences.selected_id.as_deref().filter(|id|self.processors.get(*id).is_some_and(|entry|entry.access.check().is_ok()))
    }
    pub fn snapshot(&self)->serde_json::Value{
        serde_json::json!({"enabled":self.preferences.enabled,"selectedId":self.preferences.selected_id,
            "status":if self.target().is_some(){"active"}else{"bypassed"},
            "processors":self.processors.iter().filter(|(_,entry)|entry.access.check().is_ok()).map(|(id,entry)|serde_json::json!({"id":id,"name":entry.name})).collect::<Vec<_>>()})
    }
}



















