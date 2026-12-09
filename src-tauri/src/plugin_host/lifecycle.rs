use crate::models::plugin_host::{DesiredState, ErrorCode, HostError, Result, RuntimeState};
use std::collections::{BTreeSet, HashMap};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Instance {
    pub plugin_id: String,
    pub instance_id: String,
    pub revision: String,
    pub state: RuntimeState,
    pub permissions: BTreeSet<String>,
    pub(super) host_owned:bool,
    #[serde(skip)]
    preview:bool,
    #[serde(skip)]
    pub(crate) owner: Option<String>,
    #[serde(skip)]
    pub(super) desktop_window: bool,
    #[serde(skip)]
    settings:bool,
    #[serde(skip)]
    pub(super) event_lease: Arc<AtomicBool>,
    #[serde(skip)]
    pub(crate) presentation:Arc<super::desktop_presentation::Presentation>,
    #[serde(skip)]
    pub(super) runtime_started:Arc<AtomicBool>,
}

impl Instance {
    fn revoke(&self){self.event_lease.store(false,Ordering::Release);self.presentation.clear();}
    pub(crate) fn lease(&self)->std::sync::Weak<AtomicBool> {Arc::downgrade(&self.event_lease)}
}

#[derive(Default)]
pub(crate) struct Lifecycle {
    gateway: Option<std::sync::Weak<AtomicBool>>,
    desired: HashMap<String, DesiredState>,
    instances: HashMap<String, Instance>,
}

impl Lifecycle {
    pub(crate) fn bind_gateway(&mut self, lease:std::sync::Weak<AtomicBool>){self.gateway=Some(lease);}
    pub(crate) fn gateway_lease(&self)->Option<std::sync::Weak<AtomicBool>>{self.gateway.clone()}
    pub(crate) fn require_gateway(&self)->Result<()>{
        if self.gateway.as_ref().is_some_and(|lease|!lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))){return Err(HostError::new(ErrorCode::ServiceUnavailable,"Service gateway is stopped"));}
        Ok(())
    }
    pub(super) fn instance(&self, instance_id: &str) -> Option<&Instance> {
        self.instances.get(instance_id)
    }

    pub fn snapshot(&self) -> Vec<Instance> {
        let mut instances: Vec<_> = self.instances.values().cloned().collect();
        instances.sort_by(|left, right| left.plugin_id.cmp(&right.plugin_id));
        instances
    }

    pub fn start(
        &mut self,
        plugin_id: &str,
        revision: &str,
        permissions: BTreeSet<String>,
    ) -> Result<Instance> {
        self.start_owned(plugin_id,revision,permissions,false,false,false,None,false)
    }

    pub(super) fn start_desktop_window(
        &mut self, plugin_id: &str, revision: &str, permissions: BTreeSet<String>,
    ) -> Result<Instance> {
        self.start_owned(plugin_id,revision,permissions,false,false,false,None,true)
    }

    pub(crate) fn start_background(&mut self,plugin_id:&str,revision:&str,permissions:BTreeSet<String>)->Result<Instance>{
        self.start_owned(plugin_id,revision,permissions,true,false,false,None,false)
    }

    pub(super) fn start_preview(&mut self, plugin_id:&str, revision:&str, permissions:BTreeSet<String>)->Result<Instance>{
        self.start_owned(plugin_id,revision,permissions,false,true,false,None,false)
    }

    pub(super) fn start_settings(&mut self, plugin_id:&str, revision:&str, permissions:BTreeSet<String>)->Result<Instance>{
        self.start_owned(plugin_id,revision,permissions,false,false,true,None,false)
    }

    fn start_owned(&mut self,plugin_id:&str,revision:&str,permissions:BTreeSet<String>,host_owned:bool,preview:bool,settings:bool,owner:Option<&str>,desktop_window:bool)->Result<Instance>{
        if self.instances.values().any(|instance| instance.plugin_id == plugin_id
            && ((instance.host_owned == host_owned && instance.preview == preview && instance.settings == settings && instance.owner.as_deref()==owner && instance.desktop_window==desktop_window) || instance.revision != revision)) {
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
            preview,
            owner: owner.map(str::to_owned),
            desktop_window,
            settings,
            event_lease: Arc::new(AtomicBool::new(true)),
            presentation:Arc::default(),
            runtime_started:Arc::new(AtomicBool::new(false)),
        };
        self.desired.insert(plugin_id.into(), DesiredState::Enabled);
        self.instances.insert(instance.instance_id.clone(), instance.clone());
        Ok(instance)
    }

    pub(crate) fn start_for_owner(&mut self, plugin:&str, revision:&str, permissions:BTreeSet<String>, owner:&str, preview:bool, settings:bool)->Result<Instance> {
        self.start_owned(plugin,revision,permissions,false,preview,settings,Some(owner),false)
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
    pub(crate) fn failed(&mut self, plugin_id:&str, instance_id:&str)->Result<()> {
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

    pub(crate) fn window_stopped(&mut self,plugin_id:&str,instance_id:&str)->Result<()>{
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













































































