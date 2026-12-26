use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Result, RuntimeState};
use std::collections::{BTreeSet, HashMap};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub plugin_id: String,
    pub instance_id: String,
    pub revision: String,
    pub state: RuntimeState,
    pub permissions: BTreeSet<String>,
    pub host_owned:bool,
    pub desktop_owned:bool,
    #[serde(skip)]
    preview:bool,
    #[serde(skip)]
    pub owner: Option<String>,
    #[serde(skip)]
    pub window_id: Option<String>,
    #[serde(skip)]
    settings:bool,
    #[serde(skip)]
    pub event_lease: Arc<AtomicBool>,
    #[serde(skip)]
    pub presentation:Arc<crate::presentation::Presentation>,
    #[serde(skip)]
    pub runtime_started:Arc<AtomicBool>,
}

impl Instance {
    fn revoke(&self){self.event_lease.store(false,Ordering::Release);self.presentation.clear();}
    pub fn lease(&self)->std::sync::Weak<AtomicBool> {Arc::downgrade(&self.event_lease)}
}

#[derive(Default)]
pub struct Lifecycle {
    gateway: Option<std::sync::Weak<AtomicBool>>,
    desired: HashMap<String, DesiredState>,
    instances: HashMap<String, Instance>,
    windows: HashMap<String, mono_ipc_protocol::desktop::Window>,
}

impl Lifecycle {
    pub fn bind_gateway(&mut self, lease:std::sync::Weak<AtomicBool>){self.gateway=Some(lease);}
    pub fn gateway_lease(&self)->Option<std::sync::Weak<AtomicBool>>{self.gateway.clone()}
    pub fn require_gateway(&self)->Result<()>{
        if self.gateway.as_ref().is_some_and(|lease|!lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))){return Err(HostError::new(ErrorCode::ServiceUnavailable,"Service gateway is stopped"));}
        Ok(())
    }
    pub fn instance(&self, instance_id: &str) -> Option<&Instance> {
        self.instances.get(instance_id)
    }

    pub fn snapshot(&self) -> Vec<Instance> {
        let mut instances: Vec<_> = self.instances.values().cloned().collect();
        instances.sort_by(|left, right| left.plugin_id.cmp(&right.plugin_id));
        instances
    }

    #[cfg(test)]
    pub fn start(
        &mut self,
        plugin_id: &str,
        revision: &str,
        permissions: BTreeSet<String>,
    ) -> Result<Instance> {
        self.start_owned(plugin_id,revision,permissions,false,false,false,None,None)
    }

    pub fn start_window(&mut self, plugin_id:&str,revision:&str,permissions:BTreeSet<String>,window_id:&str)->Result<Instance>{
        if !self.windows.contains_key(window_id){return Err(HostError::new(ErrorCode::PermissionDenied,"Native window is not registered"));}
        self.start_owned(plugin_id,revision,permissions,false,false,false,None,Some(window_id))
    }
    pub fn register_window(&mut self,window:mono_ipc_protocol::desktop::Window)->Result<()>{
        use mono_ipc_protocol::desktop::WindowScope;
        if uuid::Uuid::parse_str(&window.id).is_err() || window.label.is_empty() || window.label.len()>128
            || !window.label.bytes().all(|byte|byte.is_ascii_alphanumeric()||matches!(byte,b'-'|b'_'))
            || self.windows.len()>=32 || self.windows.values().any(|existing| existing.label==window.label || existing.id==window.id
                || (window.scope==WindowScope::Application&&existing.scope==window.scope)){
            return Err(HostError::new(ErrorCode::PermissionDenied,"Invalid or already registered native window"));
        }
        self.windows.insert(window.id.clone(),window);Ok(())
    }
    pub fn window_scope(&self,id:&str)->Option<mono_ipc_protocol::desktop::WindowScope>{self.windows.get(id).map(|window|window.scope)}
    pub fn registered_window(&self,window:&mono_ipc_protocol::desktop::Window)->bool{self.windows.get(&window.id)==Some(window)}
    pub fn application_window(&self)->Option<&str>{
        self.windows.values().find(|w|w.scope==mono_ipc_protocol::desktop::WindowScope::Application).map(|w|w.id.as_str())
    }
    pub fn instance_in_scope(&self,instance:&Instance,scope:mono_ipc_protocol::desktop::WindowScope)->bool{
        instance.window_id.as_deref().and_then(|id|self.window_scope(id))==Some(scope)
    }
    pub fn retire_window(&mut self,window:&mono_ipc_protocol::desktop::Window)->bool{
        if !self.registered_window(window){return false;}
        self.windows.remove(&window.id);
        self.instances.retain(|_,item|{
            if item.window_id.as_deref()==Some(window.id.as_str()){item.revoke();false}else{true}
        });
        true
    }
    pub fn retire_native_windows(&mut self){
        for window in self.windows.values().cloned().collect::<Vec<_>>(){self.retire_window(&window);}
    }

    pub fn start_background(&mut self,plugin_id:&str,revision:&str,permissions:BTreeSet<String>)->Result<Instance>{
        self.start_owned(plugin_id,revision,permissions,true,false,false,None,None)
    }

    pub fn start_desktop_provider(&mut self,plugin_id:&str,revision:&str,permissions:BTreeSet<String>)->Result<Instance>{
        let mut instance=self.start_background(plugin_id,revision,permissions)?;
        self.instances.get_mut(&instance.instance_id).expect("new provider").desktop_owned=true;
        instance.desktop_owned=true;
        Ok(instance)
    }

    fn start_owned(&mut self,plugin_id:&str,revision:&str,permissions:BTreeSet<String>,host_owned:bool,preview:bool,settings:bool,owner:Option<&str>,window_id:Option<&str>)->Result<Instance>{
        if self.instances.values().any(|instance| instance.plugin_id == plugin_id
            && ((instance.host_owned == host_owned && instance.preview == preview && instance.settings == settings && instance.owner.as_deref()==owner && instance.window_id.as_deref()==window_id) || instance.revision != revision)) {
            return Err(HostError::new(
                ErrorCode::Conflict,
                "Plugin instance already exists",
            ));
        }
        if revision.len() != 64 || !revision.bytes().all(|c| c.is_ascii_hexdigit()) {
            return Err(HostError::invalid("Invalid package revision"));
        }
        let instance = Instance {
            plugin_id: plugin_id.into(),
            instance_id: uuid::Uuid::new_v4().to_string(),
            revision: revision.into(),
            state: RuntimeState::Starting,
            permissions,
            host_owned,
            desktop_owned:false,
            preview,
            owner: owner.map(str::to_owned),
            window_id:window_id.map(str::to_owned),
            settings,
            event_lease: Arc::new(AtomicBool::new(true)),
            presentation:Arc::default(),
            runtime_started:Arc::new(AtomicBool::new(false)),
        };
        self.desired.insert(plugin_id.into(), DesiredState::Enabled);
        self.instances.insert(instance.instance_id.clone(), instance.clone());
        Ok(instance)
    }

    pub fn start_for_owner(&mut self, plugin:&str, revision:&str, permissions:BTreeSet<String>, owner:&str, preview:bool, settings:bool)->Result<Instance> {
        self.start_owned(plugin,revision,permissions,false,preview,settings,Some(owner),None)
    }

    pub fn ready(&mut self, plugin_id: &str, instance_id: &str) -> Result<()> {
        let instance = self.current_mut(plugin_id, instance_id)?;
        if !matches!(
            instance.state,
            RuntimeState::Starting | RuntimeState::Waiting | RuntimeState::Running
        ) {
            return Err(HostError::new(
                ErrorCode::Conflict,
                "Instance cannot enter running state",
            ));
        }
        instance.state = RuntimeState::Running;
        Ok(())
    }

    pub fn waiting(&mut self, plugin_id: &str, instance_id: &str) -> Result<()> {
        let instance = self.current_mut(plugin_id, instance_id)?;
        if !matches!(
            instance.state,
            RuntimeState::Starting | RuntimeState::Running | RuntimeState::Waiting
        ) {
            return Err(HostError::new(
                ErrorCode::PluginDisabled,
                "Instance cannot wait for dependencies",
            ));
        }
        instance.state = RuntimeState::Waiting;
        Ok(())
    }

    pub fn authorize(
        &self,
        plugin_id: &str,
        instance_id: &str,
        permission: Option<&str>,
    ) -> Result<&Instance> {
        let instance = self
            .instances
            .get(instance_id)
            .filter(|i| i.plugin_id == plugin_id)
            .ok_or_else(|| {
                HostError::new(ErrorCode::PluginDisabled, "Instance is no longer current")
            })?;
        if self.desired.get(plugin_id) != Some(&DesiredState::Enabled)
            || !matches!(
                instance.state,
                RuntimeState::Starting | RuntimeState::Waiting | RuntimeState::Running
            )
        {
            return Err(HostError::new(
                ErrorCode::PluginDisabled,
                "Instance is not authorized to run",
            ));
        }
        if permission.is_some_and(|p| !instance.permissions.contains(p)) {
            return Err(HostError::new(
                ErrorCode::PermissionDenied,
                "Permission is not granted",
            ));
        }
        Ok(instance)
    }

    










    pub fn request_stop(&mut self, plugin_id: &str, instance_id: &str) -> Result<()> {
        let instance = self.current_mut(plugin_id, instance_id)?;
        if instance.state == RuntimeState::Stopping {
            return Ok(());
        }
        self.authorize(plugin_id, instance_id, None)?;
        self.current_mut(plugin_id, instance_id)?.revoke();
        self.current_mut(plugin_id, instance_id)?.state = RuntimeState::Stopping;
        Ok(())
    }

    // A failed runtime keeps its identity until owned resources are confirmed
    // stopped. Its service leases must be revoked before publishing failure.
    pub fn failed(&mut self, plugin_id:&str, instance_id:&str)->Result<()> {
        let instance=self.current_mut(plugin_id,instance_id)?;
        if instance.state==RuntimeState::Stopping{return Ok(());}
        instance.revoke();instance.state=RuntimeState::Failed;Ok(())
    }

    // Cleanup completion is distinct from business authorization: the revoked
    // instance can acknowledge cleanup, but cannot use normal services.
    pub fn stopped(&mut self, plugin_id: &str, instance_id: &str) -> Result<()> {
        let instance = self.current_mut(plugin_id, instance_id)?;
        if !matches!(instance.state,RuntimeState::Stopping|RuntimeState::Failed) {
            return Err(HostError::new(
                ErrorCode::Conflict,
                "Instance is not stopping",
            ));
        }
        self.instances.remove(instance_id);
        Ok(())
    }

    pub fn window_stopped(&mut self,plugin_id:&str,instance_id:&str)->Result<()>{
        if self.current_mut(plugin_id,instance_id)?.host_owned{return Err(HostError::new(ErrorCode::PermissionDenied,"Background cleanup requires native process confirmation"));}
        self.stopped(plugin_id,instance_id)
    }

    fn current_mut(&mut self, plugin_id: &str, instance_id: &str) -> Result<&mut Instance> {
        self.instances
            .get_mut(instance_id)
            .filter(|i| i.plugin_id == plugin_id)
            .ok_or_else(|| {
                HostError::new(ErrorCode::PluginDisabled, "Instance is no longer current")
            })
    }
}















































































#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stopped_instance_revokes_authorization_and_delivery_lease() {
        let mut life=Lifecycle::default();
        let instance=life.start_background("org.test.fixture",&"a".repeat(64),["library.read".to_string()].into_iter().collect()).unwrap();
        life.ready(&instance.plugin_id,&instance.instance_id).unwrap();
        assert!(life.authorize(&instance.plugin_id,&instance.instance_id,Some("library.read")).is_ok());
        assert!(life.authorize(&instance.plugin_id,&instance.instance_id,Some("files.write")).is_err());
        let lease=instance.lease();
        life.request_stop(&instance.plugin_id,&instance.instance_id).unwrap();
        assert!(life.authorize(&instance.plugin_id,&instance.instance_id,Some("library.read")).is_err());
        assert!(!lease.upgrade().unwrap().load(Ordering::Acquire));
    }
    #[test]
    fn gateway_lease_is_checked() {
        let mut life=Lifecycle::default();
        let lease=Arc::new(AtomicBool::new(true));
        life.bind_gateway(Arc::downgrade(&lease));
        assert!(life.require_gateway().is_ok());
        lease.store(false,Ordering::Release);
        assert!(life.require_gateway().is_err());
    }
}
