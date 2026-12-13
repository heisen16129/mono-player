//! Lifecycle assembly for compiled Rust Remote providers.
use super::{native::Methods, registry::{Policies, Registry}};
use crate::{models::plugin_host::{DesiredState, ErrorCode, HostError, Result}, plugin_host::{gateway::Binding, lifecycle::Lifecycle, manifest::{self,Trust}, repository}};
use serde_json::Value;
use sha2::{Digest,Sha256};

pub(crate) type Backend = fn(&tauri::AppHandle, &crate::models::plugin_host::Request, &super::native::CallContext<'_>) -> Result<Value>;

pub(in crate::plugin_host) fn service_implementations(
    app: &tauri::AppHandle,
    backend: Backend,
    service: &str,
    methods: &[(&str, &'static str)],
) -> Methods {
    [(service.into(), methods.iter().map(|(name, business)| {
        let app = app.clone();
        let business = *business;
        let method: super::native::Method = std::sync::Arc::new(move |params, context| {
            context.check()?;
            let request = crate::models::plugin_host::Request {
                api_version: 2,
                request_id: uuid::Uuid::new_v4().to_string(),
                method: business.into(),
                params,
            };
            backend(&app, &request, context)
        });
        ((*name).into(), method)
    }).collect())].into()
}

pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,source:&[u8],contracts:&Value,policies:&Policies,event_policies:&Policies,implementations:Methods)->Result<Binding>{
    let manifest=manifest::parse(source,Trust::Builtin,env!("CARGO_PKG_VERSION"))?;
    let id=&manifest.id;
    if repository::get(db,id)?.is_some_and(|package|package.desired==DesiredState::Disabled){
        return Err(HostError::new(ErrorCode::PluginDisabled,"Business backend is disabled"));
    }
    if let Some(old)=life.snapshot().into_iter().find(|instance|&instance.plugin_id==id){
        life.request_stop(id,&old.instance_id)?;life.stopped(id,&old.instance_id)?;
    }
    let revision=format!("{:x}",Sha256::digest(source));
    let mut created=None;
    let result=db.batch(|transaction|{
        repository::install(transaction,&manifest,&revision,Trust::Builtin)?;
        repository::authorize(transaction,id,&revision,&[])?;
        let instance=life.start_background(id,&revision,Default::default())?;
        let binding=Binding{plugin_id:id.clone(),instance_id:instance.instance_id,revision:revision.clone()};created=Some(binding.clone());
        life.ready(id,&binding.instance_id)?;registry.publish_rust(transaction,life,&binding,"service",contracts,policies,event_policies,implementations)?;Ok(binding)
    });
    let binding=match result{Ok(binding)=>binding,Err(error)=>{if let Some(binding)=created{let _=life.request_stop(id,&binding.instance_id);let _=life.stopped(id,&binding.instance_id);}return Err(error);}};
    Ok(binding)
}
