//! Registered audio transcoding service. Finite conversions return owned
//! files; isolated HTTP workers redeem scoped plans and encode in-process.
//! Only authorization/metadata crosses the gateway, never audio samples.
mod encode;
mod input;
mod hls;

use crate::models::plugin_host::{ErrorCode,HostError,Result};
use crate::plugin_host::{self as host,gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}},storage::sqlite::Control,storage_files};
use serde::{Deserialize,Serialize};
use serde_json::{Value,json};
use std::{collections::HashMap,io::{Seek,SeekFrom,Write},path::PathBuf,sync::{Arc,atomic::{AtomicUsize,Ordering}},time::{Duration,Instant}};
use tauri::Manager;

pub(crate) const SERVICE:&str="mono.audio-transcode-host-service";
#[derive(Clone,Debug,PartialEq,Eq)]
pub(crate) enum Audio {File(PathBuf),Remote(reqwest::Url)}
#[derive(Clone,Copy,Debug,Deserialize,Serialize,PartialEq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Options {pub seek:f64,pub speed:f64,pub normalize:bool}
impl Options {pub fn valid(self)->bool {(0.0..=86_400.0).contains(&self.seek)&&(0.5..=2.0).contains(&self.speed)}}

pub(crate) struct TempAudio {pub path:PathBuf}
impl TempAudio {
    pub fn new()->std::io::Result<Self>{
        let directory=std::env::temp_dir().join(format!("mono-media-{}",uuid::Uuid::new_v4()));
        std::fs::create_dir(&directory)?;Ok(Self{path:directory.join("converted.mp3")})
    }
}
impl Drop for TempAudio {fn drop(&mut self){let _=std::fs::remove_file(&self.path);if let Some(dir)=self.path.parent(){let _=std::fs::remove_dir(dir);}}}

pub(crate) fn render_stream(source:&Audio,options:Options,listener_port:u16,alive:impl Fn()->bool+Send+Sync+'static,emit:impl FnMut(&[u8])->input::Result<()>)->input::Result<Vec<u8>>{
    encode::encode(source,options,listener_port,false,alive,emit)
}
pub(crate) fn render_file(source:&Audio,options:Options,listener_port:u16,asset:&TempAudio,alive:impl Fn()->bool+Send+Sync+'static)->input::Result<()> {
    let mut output=std::fs::File::create(&asset.path)?;let mut size=0u64;
    let max_size=256u64*1024*1024;
    let header=encode::encode(source,options,listener_port,true,alive,|data|{
        size=size.checked_add(data.len() as u64).filter(|size|*size<max_size).ok_or_else(||std::io::Error::other("Converted audio exceeds size limit"))?;
        output.write_all(data)?;Ok(())
    })?;
    if size==0||header.len() as u64>size{return Err(std::io::Error::other("Converted audio is incomplete").into());}
    if !header.is_empty(){output.seek(SeekFrom::Start(0))?;output.write_all(&header)?;}
    output.flush()?;Ok(())
}

// Bound the native service's finite, background conversions independently of
// the process-local HTTP streaming quota. A caller cannot invoke filesystem
// paths or URLs directly: it supplies a library track ID and checked options.
static ACTIVE:AtomicUsize=AtomicUsize::new(0);
struct Job;
impl Job {fn reserve()->Result<Self>{ACTIVE.fetch_update(Ordering::AcqRel,Ordering::Acquire,|count|(count<4).then_some(count+1)).map_err(|_|HostError::new(ErrorCode::Conflict,"Audio conversion queue is full"))?;Ok(Self)}}
impl Drop for Job{fn drop(&mut self){ACTIVE.fetch_sub(1,Ordering::AcqRel);}}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Audio conversion unavailable")}

// Plans are capability-bound to the authenticated caller/module and provider.
// They cannot be minted by the HTTP listener or redeemed by a different plugin.
struct Plan {
    source: Audio,
    options: Options,
    access: host::remote::access::Access,
    expires: Instant,
    preflight: bool,
}
#[derive(Default)]
pub(crate) struct Plans(HashMap<String,Plan>);
impl Plans {
    fn issue(&mut self, source:Audio,options:Options,context:&host::remote::native::CallContext<'_>)->Result<Value>{
        context.check()?;
        let now=Instant::now();
        self.0.retain(|_,plan|plan.expires>now && plan.access.check().is_ok());
        let same_owner=|plan:&&Plan| same_binding(&plan.access.consumer_binding,&context.access.consumer_binding);
        if self.0.len()>=2048 || self.0.values().filter(same_owner).count()>=512 {
            return Err(HostError::new(ErrorCode::Conflict,"Too many pending audio streams"));
        }
        let preflight=matches!(&source,Audio::File(_)) && options.seek>0.0;
        let key=uuid::Uuid::new_v4().simple().to_string();
        let expires=now+Duration::from_secs(if preflight{600}else{4*60*60});
        self.0.insert(key.clone(),Plan{source,options,access:context.access.clone(),expires,preflight});
        Ok(json!({"key":key,"preflight":preflight}))
    }
    pub(crate) fn redeem(&mut self,binding:&Binding,module:&str,key:&str)->Result<Value>{
        let now=Instant::now();
        let plan=self.0.get_mut(key).filter(|plan|plan.expires>now
            && same_binding(&plan.access.consumer_binding,binding)
            && plan.access.consumer_module==module).ok_or_else(||HostError::new(ErrorCode::PermissionDenied,"Audio stream is not owned by this plugin"))?;
        plan.access.check()?;
        if !plan.preflight{plan.expires=now+Duration::from_secs(4*60*60);}
        Ok(match &plan.source{
            Audio::File(path)=>json!({"path":path,"options":plan.options,"preflight":plan.preflight}),
            Audio::Remote(url)=>json!({"url":url.as_str(),"options":plan.options,"preflight":false}),
        })
    }
}
fn same_binding(a:&Binding,b:&Binding)->bool{
    a.plugin_id==b.plugin_id && a.instance_id==b.instance_id && a.revision==b.revision
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct StreamSource{track_id:Option<i64>,url:Option<String>}
fn prepare_stream(state:&host::commands::HostState,params:Value,context:&host::remote::native::CallContext<'_>)->Result<Value>{
    context.check()?;
    let domains=state.domains.as_ref().ok_or_else(unavailable)?;
    let package=host::repository::get(domains,&context.access.consumer_binding.plugin_id)?.ok_or_else(unavailable)?;
    // Streaming plans are usable only from an authorized isolated HTTP runtime.
    // Do not expose arbitrary remote fetches to ordinary finite-file callers.
    if !package.manifest.modules.iter().any(|item|item.id==context.access.consumer_module
        && item.runtime==crate::models::plugin_host::Runtime::HostJs && item.http==Some(true)){
        return Err(HostError::new(ErrorCode::PermissionDenied,"Audio streams require an isolated HTTP consumer"));
    }
    let options:Options=serde_json::from_value(params["options"].clone()).map_err(|_|HostError::invalid("Invalid audio options"))?;
    if !options.valid(){return Err(HostError::invalid("Invalid audio options"));}
    let input:StreamSource=serde_json::from_value(params["source"].clone()).map_err(|_|HostError::invalid("Invalid audio source"))?;
    let source=match (input.track_id,input.url){
        (Some(id),None) if id>0=>Audio::File(track_path(domains,id,context)?),
        (None,Some(url)) if url.len()<=16*1024=>{
            let url=reqwest::Url::parse(&url).map_err(|_|HostError::invalid("Invalid audio URL"))?;
            if !input::checked_url(&url,0){return Err(HostError::invalid("Invalid audio URL"));}
            Audio::Remote(url)
        }
        _=>return Err(HostError::invalid("Specify exactly one audio source")),
    };
    state.audio_stream_plans.lock().map_err(|_|unavailable())?.issue(source,options,context)
}
fn track_path(domains:&host::storage::domain::Domains,track_id:i64,context:&host::remote::native::CallContext<'_>)->Result<PathBuf>{
    let track=host::library_remote::repository::library_domain::playback::playback_track(domains,host::library_remote::models::library_api::TrackQuery{track_id},&Control::from_remote(context))?.ok_or_else(||HostError::new(ErrorCode::NotFound,"Local track not found"))?;
    let path=PathBuf::from(track.path);
    if !path.is_absolute(){return Err(HostError::invalid("Local audio path is invalid"));}
    Ok(path)
}
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry)->Result<Binding>{
    let transcode_app=app.clone();
    let stream_app=app.clone();
    mount_endpoint(db,life,registry,
        Arc::new(move|params,context|transcode(&transcode_app.state::<host::commands::HostState>(),params,context)),
        Arc::new(move|params,context|prepare_stream(&stream_app.state::<host::commands::HostState>(),params,context)))
}
fn mount_endpoint(db:&impl host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,handler:host::remote::native::Method,stream_handler:host::remote::native::Method)->Result<Binding>{
    let contract:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/audio-transcode-remote.json")).expect("compiled audio conversion contract");
    let policies:Policies=[(SERVICE.into(),[
        ("transcode".into(),["services.call","library.read","source.media.read","files.read"].into_iter().map(str::to_owned).collect()),
        ("prepareStream".into(),["services.call","library.read","source.media.read","files.read","runtime.host-js.execute"].into_iter().map(str::to_owned).collect()),
    ].into())].into();
    let methods:Methods=[(SERVICE.into(),[("transcode".into(),handler),("prepareStream".into(),stream_handler)].into())].into();
    host::remote::builtin::mount(db,life,registry,include_bytes!("package.json"),&json!([contract]),&policies,&Policies::new(),methods)
}
fn transcode(state:&host::commands::HostState,params:Value,context:&host::remote::native::CallContext<'_>)->Result<Value>{
        context.check()?;
        let _job=Job::reserve()?;
        let track_id=params["trackId"].as_i64().filter(|id|*id>0).ok_or_else(||HostError::invalid("Invalid library track ID"))?;
        let options:Options=serde_json::from_value(params["options"].clone()).map_err(|_|HostError::invalid("Invalid audio options"))?;
        if !options.valid(){return Err(HostError::invalid("Invalid audio options"));}
        let domains=state.domains.as_ref().ok_or_else(unavailable)?;
        let path=track_path(domains,track_id,context)?;
        let asset=Arc::new(TempAudio::new().map_err(|_|unavailable())?);
        let guard=context.guard();
        render_file(&Audio::File(path),options,0,&asset,move||guard.check().is_ok()).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Unable to convert this audio format"))?;
        context.check()?;
        let size=std::fs::metadata(&asset.path).map_err(|_|unavailable())?.len();
        let reader={
            let life=state.lifecycle.lock().map_err(|_|unavailable())?;
            let registry=state.remote_services.lock().map_err(|_|unavailable())?;
            storage_files::open_resolved_reader(&asset.path,&context.access.consumer_binding,&life,&registry)?.with_asset_lease(asset)
        };
        let mut resources=state.file_resources.lock().map_err(|_|unavailable())?;
        if resources.is_none(){*resources=Some(storage_files::Resources::start().map_err(|_|unavailable())?);}
        let mut resource=resources.as_ref().unwrap().open_encoded_mp3(reader,context.access.clone()).map_err(|_|unavailable())?;
        resource["mimeType"]=json!("audio/mpeg");resource["size"]=json!(size);Ok(resource)
}

#[cfg(test)]
mod tests {
    use super::*;
    use host::{commands::HostState, manifest::{self,Trust},repository::Catalog, requests::Deadline, storage::domain::Domains};
    use std::time::Duration;

    // Only initialize the fixture's file provider registrations. The actual
    // file scope, generated resource reader, transcode endpoint and HTTP reads
    // below use the production implementations.
    fn file_provider(db:&Domains,life:&mut Lifecycle,registry:&mut Registry,manifest:&[u8],raw:&[u8]) {
        let contract:Value=serde_json::from_slice(raw).unwrap();let id=contract["serviceId"].as_str().unwrap();
        let methods:std::collections::BTreeMap<_,_>=contract["methods"].as_object().unwrap().keys().map(|name|{
            let f:host::remote::native::Method=Arc::new(|_,_|panic!("fixture did not expect a file provider RPC"));(name.clone(),f)
        }).collect();
        let policies:Policies=[(id.into(),methods.keys().map(|name|(name.clone(),vec!["services.call".into(),"files.read".into()])).collect())].into();
        let events:Policies=if let Some(events)=contract.get("events").and_then(Value::as_object){[(id.into(),events.keys().map(|name|(name.clone(),vec!["services.subscribe".into(),"files.read".into()])).collect())].into()}else{Policies::new()};
        host::remote::builtin::mount(db,life,registry,manifest,&json!([contract]),&policies,&events,[(id.into(),methods)].into()).unwrap();
    }
    fn consumer(db:&Domains,life:&mut Lifecycle,id:&str,granted:bool)->Binding {
        let permissions=vec!["runtime.ui.execute","services.call","library.read","source.media.read","files.read"];
        let raw=json!({"name":id,"mono":{"plugin":{"schemaVersion":1,"apiVersion":2,"id":id,"name":"Audio service fixture","version":"1.0.0","minHostVersion":"0.1.0","dataVersion":1,"permissions":permissions,"modules":[{"id":"page","runtime":"client","entry":"ui.mjs","required":true,"provides":[]}]},"client":{"inject":[{"serviceId":SERVICE,"version":"^1.0.0"}]}}});
        let manifest=manifest::parse_package(&serde_json::to_vec(&raw).unwrap(),Trust::Untrusted,env!("CARGO_PKG_VERSION")).unwrap();let revision=if granted{"a".repeat(64)}else{"b".repeat(64)};
        db.install(&manifest,&revision,Trust::Untrusted).unwrap();let mut grants=manifest.permissions.clone();if !granted{grants.retain(|grant|grant!="source.media.read");}db.authorize(id,&revision,&grants).unwrap();
        let instance=life.start(id,&revision,grants.into_iter().collect()).unwrap();life.ready(id,&instance.instance_id).unwrap();Binding{plugin_id:id.into(),instance_id:instance.instance_id,revision}
    }
    #[test]
    fn registered_third_party_service_converts_and_returns_scoped_mp3() {
        let root=std::env::temp_dir().join(format!("mono-transcode-service-test-{}",uuid::Uuid::new_v4()));std::fs::create_dir(&root).unwrap();
        let db=Domains::open(&root).unwrap();let state=Arc::new(HostState::new_domains(root.join("plugin-packages"),db.clone()).unwrap());
        let wav=root.join("silence.wav");let bytes=8000u32*3*2;
        let mut data=Vec::new();data.extend_from_slice(b"RIFF");data.extend_from_slice(&(36+bytes).to_le_bytes());data.extend_from_slice(b"WAVEfmt ");data.extend_from_slice(&16u32.to_le_bytes());data.extend_from_slice(&1u16.to_le_bytes());data.extend_from_slice(&1u16.to_le_bytes());data.extend_from_slice(&8000u32.to_le_bytes());data.extend_from_slice(&16000u32.to_le_bytes());data.extend_from_slice(&2u16.to_le_bytes());data.extend_from_slice(&16u16.to_le_bytes());data.extend_from_slice(b"data");data.extend_from_slice(&bytes.to_le_bytes());data.resize(44+bytes as usize,0);std::fs::write(&wav,data).unwrap();
        let sql=rusqlite::Connection::open(root.join("mono.sqlite")).unwrap();sql.execute("INSERT INTO tracks(id,path,title,duration) VALUES(1,?1,'silence fixture',3)",[wav.to_str().unwrap()]).unwrap();drop(sql);
        let (allowed,denied,miot)={
            let mut life=state.lifecycle.lock().unwrap();let mut registry=state.remote_services.lock().unwrap();
            file_provider(&db,&mut life,&mut registry,include_bytes!("../file_operations/package.json"),include_bytes!("../../../../packages/plugin-contracts/src/file-operations-remote.json"));
            file_provider(&db,&mut life,&mut registry,include_bytes!("../storage_files/package.json"),include_bytes!("../../../../packages/plugin-contracts/src/storage-files-remote.json"));
            let captured=state.clone();let streams=state.clone();mount_endpoint(&db,&mut life,&mut registry,Arc::new(move|params,ctx|transcode(&captured,params,ctx)),Arc::new(move|params,ctx|prepare_stream(&streams,params,ctx))).unwrap();
            // Authenticate the checked-in snapshot of the MiOT manifest through the regular registry.
            let manifest=manifest::parse_package(include_bytes!("../test_fixtures/miot-package.json"),Trust::Untrusted,env!("CARGO_PKG_VERSION")).unwrap();
            let revision="c".repeat(64);
            db.install(&manifest,&revision,Trust::Untrusted).unwrap();
            db.authorize(&manifest.id,&revision,&manifest.permissions).unwrap();
            let instance=life.start_background(&manifest.id,&revision,manifest.permissions.iter().cloned().collect()).unwrap();
            life.ready(&manifest.id,&instance.instance_id).unwrap();
            let miot=Binding{plugin_id:manifest.id,instance_id:instance.instance_id,revision};
            (consumer(&db,&mut life,"org.test.transcode",true),consumer(&db,&mut life,"org.test.denied-transcode",false),miot)
        };
        let access={let life=state.lifecycle.lock().unwrap();let registry=state.remote_services.lock().unwrap();
            assert!(registry.capture_by_service(&db,&life,&denied,"page",SERVICE,"transcode").is_err());
            registry.capture_by_service(&db,&life,&allowed,"page",SERVICE,"transcode").unwrap()};
        let deadline=Deadline::after(Duration::from_secs(30));let ticket=state.remote_calls.start(&allowed,"page","transcode-test","direct").unwrap();
        let endpoint=state.remote_services.lock().unwrap().rust_endpoint(&access).unwrap();
        let result=endpoint.call(json!({"trackId":1,"options":{"seek":1.0,"speed":1.5,"normalize":true}}),&host::remote::native::CallContext{access:&access,deadline,ticket:&ticket}).unwrap();
        assert_eq!(result["mimeType"],"audio/mpeg");assert!(result["size"].as_u64().unwrap()>1000);let url=result["url"].as_str().unwrap();
        let http=reqwest::blocking::Client::builder().no_proxy().timeout(Duration::from_secs(5)).build().unwrap();
        let head=http.head(url).send().unwrap();assert_eq!(head.status(),reqwest::StatusCode::OK);assert_eq!(head.headers()["content-type"],"audio/mpeg");
        let range=http.get(url).header("Range","bytes=0-15").send().unwrap();assert_eq!(range.status(),reqwest::StatusCode::PARTIAL_CONTENT);assert_eq!(range.bytes().unwrap().len(),16);
        let audio=http.get(url).send().unwrap().bytes().unwrap();let decode=rump3::decode_all(&audio).unwrap();assert!(decode.samples.iter().all(|v|v.abs()<0.001));
        // The same public registry now provides scoped stream plans to the
        // real declared MiOT backend. Clients lacking the Host JS runtime grant
        // cannot issue them, nor can a foreign module redeem a valid key.
        let stream_access={let life=state.lifecycle.lock().unwrap();let registry=state.remote_services.lock().unwrap();
            assert!(registry.capture_by_service(&db,&life,&allowed,"page",SERVICE,"prepareStream").is_err());
            registry.capture_by_service(&db,&life,&miot,"service",SERVICE,"prepareStream").unwrap()};
        let stream_endpoint=state.remote_services.lock().unwrap().rust_endpoint(&stream_access).unwrap();
        let stream_ticket=state.remote_calls.start(&miot,"service","stream-test","direct").unwrap();
        let stream_ctx=host::remote::native::CallContext{access:&stream_access,deadline,ticket:&stream_ticket};
        let plan=stream_endpoint.call(json!({"source":{"trackId":1},"options":{"seek":1.0,"speed":1.5,"normalize":true}}),&stream_ctx).unwrap();
        assert_eq!(plan["preflight"],true);assert!(plan.get("path").is_none());
        let key=plan["key"].as_str().unwrap();
        {
            let mut plans=state.audio_stream_plans.lock().unwrap();
            assert!(plans.redeem(&allowed,"page",key).is_err());
            assert!(plans.redeem(&miot,"page",key).is_err());
            let redeemed=plans.redeem(&miot,"service",key).unwrap();
            assert_eq!(redeemed["path"],wav.to_str().unwrap());
            assert_eq!(redeemed["options"],json!({"seek":1.0,"speed":1.5,"normalize":true}));
        }
        let radio_ticket=state.remote_calls.start(&miot,"service","radio-test","direct").unwrap();
        let radio_ctx=host::remote::native::CallContext{access:&stream_access,deadline,ticket:&radio_ticket};
        let radio=stream_endpoint.call(json!({"source":{"url":"https://audio.example.invalid/radio.m3u8"},"options":{"seek":0.0,"speed":1.0,"normalize":false}}),&radio_ctx).unwrap();
        assert_eq!(radio["preflight"],false);
        assert_eq!(state.audio_stream_plans.lock().unwrap().redeem(&miot,"service",radio["key"].as_str().unwrap()).unwrap()["url"],"https://audio.example.invalid/radio.m3u8");
        state.lifecycle.lock().unwrap().failed(&miot.plugin_id,&miot.instance_id).unwrap();
        assert!(state.audio_stream_plans.lock().unwrap().redeem(&miot,"service",key).is_err());
        drop(radio_ticket);drop(stream_ticket);drop(stream_endpoint);drop(stream_access);
        let id=result["id"].as_str().unwrap();{let resources=state.file_resources.lock().unwrap();let resources=resources.as_ref().unwrap();assert!(!resources.close(id,&denied));assert!(resources.close(id,&allowed));}
        assert_eq!(http.get(url).send().unwrap().status(),reqwest::StatusCode::NOT_FOUND);
        drop(ticket);drop(endpoint);drop(access);*state.remote_services.lock().unwrap()=Registry::default();state.file_resources.lock().unwrap().take();
        db.close(&Control::new(deadline)).unwrap();drop(state);
        let target=root.canonicalize().unwrap();if target.parent()==Some(std::env::temp_dir().canonicalize().unwrap().as_path()){let _=std::fs::remove_dir_all(target);}
    }
}
