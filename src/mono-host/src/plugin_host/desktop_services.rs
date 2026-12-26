//! Desktop Rust providers are registered by the authenticated native connection.
use crate::{context::HostContext, models::plugin_host::{ErrorCode,HostError,Manifest,Request,Result},plugin_host::{self as host,commands::HostState,gateway::Binding,remote::{native::{Method,Methods},registry::Policies}}};
use mono_ipc_protocol::desktop::ProviderRegistration;
use serde_json::{json,Value};
use sha2::{Digest,Sha256};
use std::{sync::Arc,time::Duration};

struct Source { manifest: &'static [u8], contract: &'static [u8], policy: &'static [u8] }
const SOURCES: &[Source]=&[
    Source{manifest:include_bytes!("../../../mono-desktop/src/plugins/window/package.json"),contract:include_bytes!("../../../mono-desktop/src/plugins/window/remote.json"),policy:include_bytes!("../../../mono-desktop/src/plugins/window/policy.json")},
    Source{manifest:include_bytes!("../../../mono-desktop/src/plugins/tray/package.json"),contract:include_bytes!("../../../mono-desktop/src/plugins/tray/remote.json"),policy:include_bytes!("../../../mono-desktop/src/plugins/tray/policy.json")},
    Source{manifest:include_bytes!("../../../mono-desktop/src/plugins/shortcut/package.json"),contract:include_bytes!("../../../mono-desktop/src/plugins/shortcut/remote.json"),policy:include_bytes!("../../../mono-desktop/src/plugins/shortcut/policy.json")},
];
type Dispatch=Arc<dyn Fn(&str,&str,&str,&str,Value)->Result<Value>+Send+Sync>;

fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Desktop service connection unavailable")}
fn denied()->HostError{HostError::new(ErrorCode::PermissionDenied,"Desktop provider registration is not authorized")}
fn parse(bytes:&[u8])->Result<Value>{serde_json::from_slice(bytes).map_err(|_|HostError::invalid("Invalid compiled Desktop service"))}

pub fn catalog()->Result<Vec<(Manifest,String)>>{
    SOURCES.iter().map(|source| Ok((host::manifest::parse(source.manifest,host::manifest::Trust::Builtin,env!("CARGO_PKG_VERSION"))?,format!("{:x}",Sha256::digest(source.manifest))))).collect()
}

fn verified(advertised:&[ProviderRegistration])->Result<()>{
    if advertised.len()!=SOURCES.len(){return Err(denied());}
    for source in SOURCES {
        let manifest=parse(source.manifest)?;let contract=parse(source.contract)?;
        if advertised.iter().filter(|entry|entry.manifest==manifest && entry.contract==contract).count()!=1{return Err(denied());}
    }
    Ok(())
}

pub(crate) fn register(app:&HostContext,advertised:&[ProviderRegistration],dispatch:Dispatch)->Result<Vec<Binding>>{
    // Only the trusted Desktop executable reaches here. Compare the actual
    // advertised manifest/contract against the same compiled sources; the
    // connection cannot select arbitrary service IDs or permission policies.
    verified(advertised)?;
    let state=app.state::<HostState>();let db=state.domains.as_ref().ok_or_else(unavailable)?;
    let mut life=state.lifecycle.lock().map_err(|_|unavailable())?;
    let mut registry=state.remote_services.lock().map_err(|_|unavailable())?;
    let mut mounted:Vec<Binding>=Vec::new();
    let result=(||->Result<()>{
        for source in SOURCES{
            let manifest=host::manifest::parse(source.manifest,host::manifest::Trust::Builtin,env!("CARGO_PKG_VERSION"))?;
            let contract=parse(source.contract)?;let policy=parse(source.policy)?;
            let service=contract["serviceId"].as_str().filter(|id|*id==manifest.id).ok_or_else(denied)?;
            let methods:Methods=[(service.to_owned(),contract["methods"].as_object().ok_or_else(denied)?.keys().map(|method|{
                let plugin=manifest.id.clone();let service=service.to_owned();let method_id=method.clone();let call=dispatch.clone();
                let handler:Method=Arc::new(move|params,context|{
                    context.check()?;
                    call(&plugin,&service,&method_id,&context.access.consumer_binding.plugin_id,params)
                });
                (method.clone(),handler)
            }).collect())].into();
            let methods_policy:Policies=[(service.to_owned(),serde_json::from_value(policy["methods"].clone()).map_err(|_|denied())?)].into();
            let events_policy:Policies=[(service.to_owned(),serde_json::from_value(policy["events"].clone()).map_err(|_|denied())?)].into();
            mounted.push(host::remote::builtin::mount_desktop(db,&mut life,&mut registry,source.manifest,&json!([contract]),&methods_policy,&events_policy,methods)?);
        }
        Ok(())
    })();
    if let Err(error)=result{ retire_locked(&mut life,&mut registry,&mounted);return Err(error); }
    Ok(mounted)
}

fn retire_locked(life:&mut host::lifecycle::Lifecycle,registry:&mut host::remote::registry::Registry,bindings:&[Binding]){
    for binding in bindings {
        if life.instance(&binding.instance_id).is_some_and(|instance|instance.plugin_id==binding.plugin_id && instance.revision==binding.revision){
            let _=life.request_stop(&binding.plugin_id,&binding.instance_id);
            let _=life.stopped(&binding.plugin_id,&binding.instance_id);
        }
    }
    registry.prune();
}

pub(crate) fn retire(app:&HostContext,bindings:&[Binding]){
    let state=app.state::<HostState>();
    if let Ok(mut life)=state.lifecycle.lock(){if let Ok(mut registry)=state.remote_services.lock(){retire_locked(&mut life,&mut registry,bindings);}}
    host::runtime_entries::changed(app);
}

pub(crate) fn emit(app:&HostContext,bindings:&[Binding],id:&str,service:&str,topic:&str,data:&Value)->Result<()>{
    let binding=bindings.iter().find(|binding|binding.plugin_id==id && id==service).ok_or_else(denied)?;
    let state=app.state::<HostState>();
    state.remote_services.lock().map_err(|_|unavailable())?.emit(binding,service,topic,data)?;
    Ok(())
}

pub(crate) fn request(app:&HostContext,bindings:&[Binding],id:&str,request:&Request)->Result<Value>{
    let binding=bindings.iter().find(|binding|binding.plugin_id==id).ok_or_else(denied)?;
    let state=app.state::<HostState>();
    let deadline=host::requests::Deadline::after(Duration::from_secs(30));
    let life=state.lifecycle.lock().map_err(|_|unavailable())?;
    host::remote::client::dispatch_with_lifecycle(&state,binding,"service",request,deadline,Arc::new(|_|{}),life,|db,life|{
        if host::remote::consumer::builtin_module(db,life,binding)?.as_deref()!=Some("service"){return Err(denied());}
        Ok(())
    })
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn desktop_registration_rejects_uncompiled_providers_and_tampered_contracts(){
        let mut declarations:Vec<_>=SOURCES.iter().map(|source|ProviderRegistration{manifest:parse(source.manifest).unwrap(),contract:parse(source.contract).unwrap()}).collect();
        assert!(verified(&declarations).is_ok());
        declarations[0].contract["serviceId"]=json!("mono.fake-service");assert!(verified(&declarations).is_err());
        assert!(verified(&[]).is_err());
    }
}
