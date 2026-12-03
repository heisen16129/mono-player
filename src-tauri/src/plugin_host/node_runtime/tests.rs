use super::*;
use crate::{models::plugin_host::{ErrorCode, RuntimeState}, plugin_host::{gateway::Binding, lifecycle::Lifecycle, requests::Deadline}};
use serde_json::json;
use std::{collections::BTreeMap, path::PathBuf, sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}}, time::Duration};

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let root=std::env::temp_dir().join(format!("mono-node-test-{}",uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();Self(root.canonicalize().unwrap())
    }
    fn assets(&self)->assets::Assets {
        let platform=if cfg!(windows){"win32"}else if cfg!(target_os="macos"){"darwin"}else{"linux"};
        assets::Assets::load(&PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(format!("../.reference/plugin-node-runtime/current-{platform}")).canonicalize().unwrap()).expect("prepare the pinned Node runtime before integration tests")
    }
}
impl Drop for Fixture { fn drop(&mut self) { let _=std::fs::remove_dir_all(&self.0); } }
fn deadline()->Deadline { Deadline::after(Duration::from_secs(10)) }
fn prepared(fail:bool)->admission::PreparedNode {
    let manifest=crate::plugin_host::manifest::parse(&serde_json::to_vec(&json!({
        "schemaVersion":1,"apiVersion":2,"id":"org.mono.runtime-fixture","name":"Runtime fixture","version":"1.0.0","minHostVersion":"0.1.0","dataVersion":1,
        "permissions":["runtime.node.execute"],"modules":[{"id":"backend","runtime":"node","entry":"entry.mjs","required":true,"serviceMode":"generic","provides":[{"serviceId":"org.mono.runtime-fixture.service","version":"1.0.0"}]}]
    })).unwrap(),crate::plugin_host::manifest::Trust::Untrusted,env!("CARGO_PKG_VERSION")).unwrap();
    let prefix=if fail{"globalThis.__fixtureStartupFailure=true;\n"}else{""};
    admission::PreparedNode{plugin_id:manifest.id.clone(),revision:"a".repeat(64),module_id:"backend".into(),entry:"entry.mjs".into(),exports:manifest.modules[0].provides.clone(),grants:manifest.permissions.clone(),manifest,trust:crate::plugin_host::manifest::Trust::Untrusted,
        files:BTreeMap::from([("entry.mjs".into(),format!("{prefix}{}",include_str!("fixtures/generic.mjs")).into_bytes())])}
}
fn start(life:&mut Lifecycle,id:&str,grants:Vec<String>)->Binding {
    let instance=life.start_background(id,&"a".repeat(64),grants.into_iter().collect()).unwrap();
    Binding{plugin_id:instance.plugin_id,instance_id:instance.instance_id,revision:instance.revision}
}
fn provider(life:&mut Lifecycle,id:&str)->Binding {
    let binding=start(life,id,vec![]);life.ready(id,&binding.instance_id).unwrap();binding
}

#[test]
fn runtime_manifest_is_registered_and_requires_process_provider() {
    let catalog=crate::plugin_host::profile::native::catalog().unwrap();
    let (manifest,_)=catalog.iter().find(|(manifest,_)|manifest.id==lifecycle::ID).unwrap();
    assert_eq!(manifest.modules[0].requires[0].service_id,"mono.subprocess");
    let mut life=Lifecycle::default();
    assert!(lifecycle::lease(&life).is_err());
    let runtime=provider(&mut life,lifecycle::ID);
    assert!(lifecycle::lease(&life).is_err());
    provider(&mut life,"mono.subprocess");
    assert!(lifecycle::lease(&life).is_ok());
    life.request_stop(lifecycle::ID,&runtime.instance_id).unwrap();
    assert!(lifecycle::lease(&life).is_err());
}

#[test]
fn real_node_calls_timers_errors_cancellation_and_cleanup() {
    let fixture=Fixture::new();let assets=fixture.assets();
    let mut life=Lifecycle::default();provider(&mut life,"mono.subprocess");provider(&mut life,lifecycle::ID);let module=prepared(false);let binding=start(&mut life,&module.plugin_id,module.grants.clone());
    let life=Arc::new(Mutex::new(life));let processes=Arc::new(crate::plugin_host::subprocess::service::Service::default());
    let mut process=process::Process::prepare(&processes,&life,&assets,module,&fixture.0,binding.clone(),deadline()).unwrap();
    process.attach_host_api(Arc::new(host_api::OwnData::with_events(&life,&Arc::default(),None)));
    process.activate(&life,deadline()).unwrap();life.lock().unwrap().ready(&binding.plugin_id,&binding.instance_id).unwrap();
    let call=|method|process.invoke_cancellable("org.mono.runtime-fixture.service",method,json!({}),deadline(),None,None,None).unwrap();
    assert_eq!(call("echo").data.unwrap(),json!({"value":"ready"}));
    assert_eq!(call("timer").data.unwrap(),json!({"value":"timer"}));
    let error=call("fail");assert!(!error.ok);assert_eq!(error.message.as_deref(),Some("fixture method rejected"));
    let error=call("denied");assert!(!error.ok);assert!(error.message.unwrap().contains("Node host config.get:"));
    let cancelled=Arc::new(AtomicBool::new(false));let trigger=cancelled.clone();
    let thread=std::thread::spawn(move||{std::thread::sleep(Duration::from_millis(30));trigger.store(true,Ordering::Release);});
    let error=process.invoke_cancellable("org.mono.runtime-fixture.service","slow",json!({}),deadline(),Some(&||cancelled.load(Ordering::Acquire)),None,None).err().unwrap();
    thread.join().unwrap();assert_eq!(error.code,ErrorCode::Cancelled);
    assert!(process.healthy());process.begin_cleanup();assert!(process.stop());drop(process);
    assert_eq!(std::fs::read_dir(&fixture.0).unwrap().count(),0);
    processes.shutdown();
}

#[test]
fn provider_disable_reaps_children_and_can_be_enabled_again() {
    let fixture=Fixture::new();let assets=fixture.assets();let life=Arc::new(Mutex::new(Lifecycle::default()));
    let processes=Arc::new(crate::plugin_host::subprocess::service::Service::default());
    let service=service::Service::new(life.clone(),&Arc::default(),None,processes.clone());
    let module=prepared(false);let binding=start(&mut life.lock().unwrap(),&module.plugin_id,module.grants.clone());
    assert!(service.start(&assets,module,&fixture.0,binding.clone(),deadline()).is_err());
    life.lock().unwrap().request_stop(&binding.plugin_id,&binding.instance_id).unwrap();
    life.lock().unwrap().stopped(&binding.plugin_id,&binding.instance_id).unwrap();
    {
        let mut life=life.lock().unwrap();provider(&mut life,"mono.subprocess");provider(&mut life,lifecycle::ID);
    }
    for fail in [true,false,false] {
        let module=prepared(fail);let binding=start(&mut life.lock().unwrap(),&module.plugin_id,module.grants.clone());
        let result=service.start(&assets,module,&fixture.0,binding.clone(),deadline());
        if fail {assert!(result.err().unwrap().message.contains("fixture startup rejected"));service.reap().unwrap();continue;}
        let runtime=life.lock().unwrap().snapshot().into_iter().find(|instance|instance.plugin_id==lifecycle::ID).unwrap();
        life.lock().unwrap().request_stop(lifecycle::ID,&runtime.instance_id).unwrap();
        assert_eq!(service.reap().unwrap(),1);
        assert!(!life.lock().unwrap().snapshot().iter().any(|instance|instance.plugin_id==binding.plugin_id && instance.state==RuntimeState::Running));
        let mut life=life.lock().unwrap();life.stopped(lifecycle::ID,&runtime.instance_id).unwrap();provider(&mut life,lifecycle::ID);
    }
    assert_eq!(std::fs::read_dir(&fixture.0).unwrap().count(),0);processes.shutdown();
}

fn archive(fixture:&Fixture,version:&str)->PathBuf {
    use std::io::Write;
    use sha2::{Digest,Sha256};
    let mut module=prepared(false);module.manifest.version=version.into();
    let mut files=module.files;files.insert("manifest.json".into(),serde_json::to_vec(&module.manifest).unwrap());
    let hashes:BTreeMap<_,_>=files.iter().map(|(name,bytes)|(name.clone(),format!("{:x}",Sha256::digest(bytes)))).collect();
    files.insert("integrity.json".into(),serde_json::to_vec(&json!({"algorithm":"sha256","files":hashes})).unwrap());
    let path=fixture.0.join(format!("fixture-{version}.mono-plugin"));
    let mut zip=zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
    for (name,bytes) in files {zip.start_file(name,zip::write::SimpleFileOptions::default()).unwrap();zip.write_all(&bytes).unwrap();}
    zip.finish().unwrap();path
}

#[test]
fn automatic_restore_update_disable_and_uninstall_use_current_identity() {
    use crate::{models::sqlite_domain::{PackageKey,PackageAuthorization},plugin_host::{commands::HostState,storage::{domain::Domains,sqlite::Control},catalog_management,installer,uninstaller}};
    let fixture=Fixture::new();let domains=Domains::open(&fixture.0).unwrap();
    let packages=fixture.0.join("packages");std::fs::create_dir(&packages).unwrap();
    let cache=fixture.0.join("cache");std::fs::create_dir(&cache).unwrap();
    let state=HostState::new_domains(packages.clone(),domains.clone()).unwrap();
    {
        let mut life=state.lifecycle.lock().unwrap();provider(&mut life,"mono.subprocess");
        lifecycle::ensure(&domains,&mut life).unwrap();
    }
    let installed=installer::install(&domains,&packages,&archive(&fixture,"1.0.0"),&state).unwrap();
    assert!(automatic::entries(&state,deadline()).unwrap().is_empty());
    catalog_management::authorize(&state,PackageAuthorization{key:PackageKey{id:installed.plugin_id.clone(),revision:installed.revision.clone()},grants:vec![admission::EXECUTE.into()]}).unwrap();
    let restore=|managed:&mut managed::ManagedNodes|managed.reconcile(&state,&automatic::entries(&state,deadline()).unwrap(),&packages,&cache,||Ok(fixture.assets()),deadline()).unwrap();
    let mut managed=managed::ManagedNodes::default();restore(&mut managed);
    let current=||state.lifecycle.lock().unwrap().snapshot().into_iter().find(|instance|instance.plugin_id==installed.plugin_id);
    let first=current().unwrap();assert_eq!(first.state,RuntimeState::Running);
    restore(&mut managed);assert_eq!(current().unwrap().instance_id,first.instance_id);
    // A restored coordinator also reuses a live identity rather than duplicating it.
    restore(&mut managed::ManagedNodes::default());assert_eq!(current().unwrap().instance_id,first.instance_id);
    let updated=installer::install(&domains,&packages,&archive(&fixture,"1.0.1"),&state).unwrap();
    assert!(current().is_none());restore(&mut managed);
    let second=current().unwrap();assert_ne!(second.instance_id,first.instance_id);assert_eq!(second.revision,updated.revision);assert_eq!(second.state,RuntimeState::Running);
    assert!(state.lifecycle.lock().unwrap().authorize(&first.plugin_id,&first.instance_id,None).is_err());
    catalog_management::disable(&state,PackageKey{id:updated.plugin_id.clone(),revision:updated.revision.clone()}).unwrap();
    restore(&mut managed);assert!(current().is_none());
    let result=uninstaller::uninstall(&domains,&packages,&updated.plugin_id,&updated.revision,&state.lifecycle.lock().unwrap().snapshot()).unwrap();
    assert!(!result.cleanup_pending);assert!(automatic::entries(&state,deadline()).unwrap().is_empty());
    assert_eq!(std::fs::read_dir(&cache).unwrap().count(),0);
    state.node_runtime.shutdown();state.subprocess.shutdown();drop(state);domains.close(&Control::new(deadline())).unwrap();
}
