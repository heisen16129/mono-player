//! Desktop-owned compiled Rust services; no second gateway or network listener.
pub(crate) mod window;
pub(crate) mod tray;
pub(crate) mod shortcut;
use crate::wire_types::{ErrorCode,HostError,Result};
use mono_ipc_protocol::desktop::ProviderRegistration;
use serde_json::Value;
use std::collections::BTreeMap;

type Method=fn(&tauri::AppHandle,&str,Value)->Result<Value>;
struct Service {
    id:String,
    registration:ProviderRegistration,
    methods:BTreeMap<&'static str,Method>,
}
impl Service{
    fn new(manifest:&[u8],contract:&[u8],methods:BTreeMap<&'static str,Method>)->Result<Self>{
        let manifest:Value=serde_json::from_slice(manifest).map_err(|_|HostError::invalid("Invalid Desktop plugin manifest"))?;
        let contract:Value=serde_json::from_slice(contract).map_err(|_|HostError::invalid("Invalid Desktop service contract"))?;
        let id=manifest["mono"]["plugin"]["id"].as_str().ok_or_else(||HostError::invalid("Missing Desktop plugin identity"))?.to_owned();
        let declared=contract["methods"].as_object().ok_or_else(||HostError::invalid("Missing Desktop service methods"))?;
        if manifest["name"]!=id || contract["serviceId"]!=id || declared.len()!=methods.len() || methods.keys().any(|name|!declared.contains_key(*name)){
            return Err(HostError::invalid("Desktop Rust methods do not match their contract"));
        }
        Ok(Self{id,registration:ProviderRegistration{manifest,contract},methods})
    }
}
pub(crate) struct Registry{services:BTreeMap<String,Service>}
impl Registry{
    pub fn new()->Result<Self>{
        let mut services=BTreeMap::new();
        for service in [window::register()?,tray::register()?,shortcut::register()?]{
            let id=service.id.clone();
            if services.insert(id,service).is_some(){return Err(HostError::new(ErrorCode::Conflict,"Duplicate Desktop provider"));}
        }
        Ok(Self{services})
    }
    pub fn registrations(&self)->Vec<ProviderRegistration>{
        self.services.values().map(|service|service.registration.clone()).collect()
    }
    pub fn call(&self,app:&tauri::AppHandle,plugin:&str,service:&str,method:&str,consumer:&str,params:Value)->Result<Value>{
        let provider=self.services.get(service).filter(|provider|provider.id==plugin)
            .ok_or_else(||HostError::new(ErrorCode::NotFound,"Desktop service is not registered"))?;
        let handler=provider.methods.get(method).ok_or_else(||HostError::new(ErrorCode::NotFound,"Desktop method is not registered"))?;
        handler(app,consumer,params)
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn compiled_desktop_services_match_their_advertised_contracts(){
        let registry=Registry::new().unwrap();
        assert_eq!(registry.registrations().len(),3);
        assert!(registry.services["mono.window-desktop-service"].methods.contains_key("minimizeMainWindow"));
        assert!(registry.services["mono.tray-desktop-service"].methods.contains_key("action"));
    }
}
