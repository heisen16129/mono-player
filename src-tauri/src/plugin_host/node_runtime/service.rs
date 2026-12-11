//! The compiled runtime plugin owns Node instances and their coordination.
use super::{admission::PreparedNode,assets::Assets,process::Reply,supervisor::Supervisor};
use crate::{models::plugin_host::Result,plugin_host::{commands::HostState,gateway::Binding,lifecycle::Lifecycle,requests::Deadline,remote::{access::Access,calls::Ticket,delegation::Scope,registry::Registry},storage::domain::Domains,subprocess::service::Service as Processes}};
use serde_json::Value;
use std::{path::Path,sync::{Arc,Mutex}};

pub(crate) struct Service {
    supervisor: Arc<Supervisor>,
    lifecycle: Arc<Mutex<Lifecycle>>,
    pub(crate) changes: Mutex<super::managed::ManagedNodes>,
}
impl Service {
    pub(crate) fn new(lifecycle:Arc<Mutex<Lifecycle>>,events:&Arc<Mutex<Registry>>,domains:Option<&Domains>,processes:Arc<Processes>)->Self {
        let own=Arc::new(super::host_api::OwnData::with_events(&lifecycle,events,domains));
        let supervisor=Arc::new(Supervisor::with_runtime(lifecycle.clone(),own,Arc::default(),Arc::default(),processes));
        Self{supervisor,lifecycle,changes:Mutex::default()}
    }
    fn running(&self)->Result<()> {
        let life=self.lifecycle.lock().map_err(|_|super::unavailable())?;
        super::lifecycle::lease(&life).map(|_|())
    }
    pub(crate) fn bind_gateway(&self,app:tauri::AppHandle){self.supervisor.bind_gateway(app);}
    pub(crate) fn start(&self,assets:&Assets,prepared:PreparedNode,cache:&Path,binding:Binding,deadline:Deadline)->Result<Value>{
        self.running()?;
        let result=self.supervisor.start(assets,prepared,cache,binding.clone(),deadline)?;
        if let Err(error)=self.running(){let _=self.supervisor.stop(&binding);return Err(error);}
        Ok(result)
    }
    pub(crate) fn invoke_for_scope(&self,access:&Access,params:Value,deadline:Deadline,ticket:&Ticket,scope:&Scope)->Result<Reply>{
        self.running()?;self.supervisor.invoke_for_scope(access,params,deadline,ticket,scope)
    }
    pub(crate) fn published(&self){self.supervisor.published();}
    pub(crate) fn stop(&self,binding:&Binding)->Result<bool>{self.supervisor.stop(binding)}
    pub(crate) fn reap(&self)->Result<usize>{if self.running().is_err(){self.supervisor.stop_all()}else{self.supervisor.reap()}}
    pub(crate) fn begin_shutdown(&self){self.supervisor.begin_shutdown();}
    pub(crate) fn shutdown(&self){self.supervisor.shutdown();}
    pub(crate) fn reconcile(&self,app:&tauri::AppHandle,state:&HostState,deadline:Deadline)->Result<()> {
        use tauri::Manager;
        let mut changes=self.changes.lock().map_err(|_|super::unavailable())?;
        let entries=if self.running().is_ok(){super::automatic::entries(state,deadline)?}else{
            self.supervisor.stop_all()?;
            Vec::new()
        };
        let packages=state.packages_root.as_ref().ok_or_else(super::unavailable)?;
        let cache=crate::paths::cache(app.path()).map_err(|_|super::unavailable())?.join("plugin-node-programs");
        changes.reconcile(state,&entries,packages,&cache,||Assets::for_app(app),deadline)
    }
}
