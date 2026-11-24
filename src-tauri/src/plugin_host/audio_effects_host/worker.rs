//! Audio host: selects factories registered by compiled effect plugins.
use crate::workers::audio_extension::{self,Factory};
use std::{collections::BTreeMap,sync::{Mutex,OnceLock}};
#[derive(Default)]
struct Catalog{factories:BTreeMap<&'static str,Factory>}
impl Catalog{
    fn register(&mut self,id:&'static str,factory:Factory)->Result<(),String>{
        if self.factories.contains_key(id){return Err("Audio processor already registered".into());}
        self.factories.insert(id,factory);Ok(())
    }
    fn resolve(&self,id:Option<&str>)->Result<Option<Factory>,String>{
        id.map(|id|self.factories.get(id).copied().ok_or_else(||"Audio processor is not installed".into())).transpose()
    }
}
static CATALOG:OnceLock<Mutex<Catalog>>=OnceLock::new();
pub(crate) fn register(id:&'static str,factory:Factory)->Result<(),String>{CATALOG.get_or_init(Default::default).lock().map_err(|_|"Audio catalog unavailable")?.register(id,factory)}
fn resolve(id:Option<&str>)->Result<Option<Factory>,String>{CATALOG.get_or_init(Default::default).lock().map_err(|_|"Audio catalog unavailable")?.resolve(id)}
pub(crate) fn assemble(){
    audio_extension::register_control(|method,payload|match method{
        "audio.extension.host"=>Some(match payload.get("processorId"){
            Some(serde_json::Value::Null)=>audio_extension::attach(None),
            Some(serde_json::Value::String(id))=>resolve(Some(id)).and_then(audio_extension::attach),
            _=>Err("Processor ID required".into()),
        }),
        "audio.extension.admit"=>Some(payload["processorId"].as_str().ok_or_else(||"Processor ID required".into()).and_then(|id|resolve(Some(id)).map(|_|()))),
        _=>None,
    });
}

















