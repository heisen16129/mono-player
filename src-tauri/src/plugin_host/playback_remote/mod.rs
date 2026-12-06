//! Explicit Remote surface for the compiled playback business service.
pub(crate) mod repository;
pub(crate) mod player;
pub(crate) mod audio;
pub(crate) mod operations;
mod audio_frame;
use super::{gateway::Binding, lifecycle::Lifecycle, remote::{native::Methods, registry::{Policies, Registry}}};
use crate::models::plugin_host::Result;
use serde_json::Value;
pub(crate) use super::remote::builtin::Backend;

pub(crate) const ID: &str = "mono.playback-backend";
pub(crate) const SERVICE: &str = "mono.playback-control";
const MANIFEST: &[u8] = include_bytes!("manifest.json");
pub(crate) const METHODS: &[(&str, &str)] = &[
    ("playLibraryTrack", "playback.libraryTrack"),
    ("replaceQueue", "playback.queue.replace"),
    ("readQueue", "playback.queue.read"),
    ("readCurrent", "playback.current"),
    ("readPlaybackBar", "playback.bar"),
    ("setDesktopContent", "desktop.presentation.content"), ("setDesktopClock", "desktop.presentation.clock"),
    ("publishLyrics", "desktop.lyrics.publish"),
    ("takeDesktopAction", "desktop.actions.take"),
    ("isPlaying", "playback.isPlaying"),
    ("readState", "playback.state"),
    ("setMuted", "playback.muted"),
    ("pause", "playback.pause"),
    ("stop", "playback.stop"),
    ("seek", "playback.seek"),
    ("setVolume", "playback.volume"),
    ("setSpeed", "playback.speed"),
    ("insertNext", "playback.queue.next"),
    ("append", "playback.queue.append"),
    ("remove", "playback.queue.remove"),
    ("setPlaybackMode", "playback.queue.mode"),
    ("restoreQueue", "playback.queue.restore"),
    ("resume", "playback.resume"),
    ("play", "playback.play"),
    ("playQueueIndex", "playback.index"),
    ("startQueue", "playback.start"),
    ("next", "playback.next"),
    ("previous", "playback.previous"),
    ("changeQuality", "playback.quality"),
    ("readSession", "playback.session"),
    ("defaultCacheDir", "playback.cache.default"),
    ("systemTempCacheDir", "playback.cache.temp"),
    ("cacheStatus", "playback.cache.status"),
    ("clearCache", "playback.cache.clear"),
];
fn contract() -> Value {
    serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/playback-remote.json")).expect("compiled playback contract")
}

#[cfg(test)]
#[test]
fn playback_remote_contract_can_be_registered() {
    let services = serde_json::json!([contract()]);
    let exports = [crate::models::plugin_host::ServiceExport {
        service_id: SERVICE.into(),
        version: "1.0.0".into(),
    }];
    let methods = super::remote::contract::methods(&services, &exports).expect("valid playback contract");
    let output = &methods[SERVICE]["readQueue"].output;
    let queue = serde_json::json!({
        "currentIndex": null, "currentSource": null, "playbackMode": "repeat",
        "sources": [], "tracks": []
    });
    assert!(output.accepts(&queue));
    assert!(!output.accepts(&Value::String(queue.to_string())));
}
fn policies() -> Policies {
    [(SERVICE.into(),METHODS.iter().map(|(name,_)|{
        let permissions:&[&str]=match *name {
            "readCurrent"|"readPlaybackBar"|"readQueue"|"isPlaying"|"readState"|"readSession" => &["services.call","playback.read"],
            "pause"|"stop"|"seek"|"setVolume"|"setMuted"|"setSpeed" => &["services.call","playback.control"],
            "insertNext"|"append"|"remove"|"setPlaybackMode"|"restoreQueue"|"replaceQueue" => &["services.call","playback.read","playback.queue.write"],
            "playLibraryTrack" => &["services.call","library.read","playback.read","playback.control","playback.queue.write"],
            "resume"|"play"|"playQueueIndex"|"startQueue"|"next"|"previous"|"changeQuality" => &["services.call","playback.read","playback.control","playback.queue.write"],
            "defaultCacheDir"|"systemTempCacheDir"|"cacheStatus" => &["services.call","playback.cache.read"],
            "setDesktopContent"|"setDesktopClock"|"publishLyrics" => &["services.call","desktop.presentation.write"],
            "takeDesktopAction" => &["services.call","desktop.actions.receive"],
            "clearCache" => &["services.call","playback.cache.read","playback.cache.clear"],
            _=>unreachable!("compiled playback method"),
        };
        ((*name).into(),permissions.iter().map(|permission|(*permission).into()).collect())
    }).collect())].into()
}
pub(crate) const EVENTS: &[(&str,&str)] = &[
    ("ended","playback.read"), ("error","playback.read"),
    ("cacheChanged","playback.cache.read"), ("outputDeviceFallback","playback.read"),
    ("queue","playback.read"), ("advanced","playback.read"), ("coverChanged","playback.read"),
    ("state","playback.read"),
    ("playbackStatusChanged","playback.read"),
    ("audioFrame","playback.read"),
    ("desktopAction","desktop.actions.receive"),
    ("desktopLyricsClosed","desktop.actions.receive"),
    ("lyricsChanged","desktop.presentation.read"),
];
fn event_policies()->Policies {
    [(SERVICE.into(),EVENTS.iter().map(|(topic,permission)|{
        ((*topic).into(),vec!["services.subscribe".into(),(*permission).into()])
    }).collect())].into()
}
pub(crate) fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,implementations:Methods)->Result<Binding>{
    super::remote::builtin::mount(db,life,registry,MANIFEST,&serde_json::json!([contract()]),&policies(),&event_policies(),implementations)
}
pub(crate) fn implementations(app:&tauri::AppHandle,backend:Backend)->Methods{
    [(SERVICE.into(),METHODS.iter().map(|(name,business)|{
        let app=app.clone();let business=*business;
        let method:super::remote::native::Method=std::sync::Arc::new(move |params,context|{

            context.check()?;
            let request=crate::models::plugin_host::Request{api_version:2,request_id:uuid::Uuid::new_v4().to_string(),method:business.into(),params};
            backend(&app,&request,context)
        });
        ((*name).into(),method)
    }).collect())].into()
}

pub(crate) fn has_event(topic:&str)->bool { EVENTS.iter().any(|(name,_)|*name==topic) }
pub(crate) fn emit(app:&tauri::AppHandle,topic:&str,value:&Value) {
    use tauri::Manager;
    let Some(host)=app.try_state::<super::commands::HostState>() else{return;};
    if let Ok(mut registry)=host.remote_services.lock() {
        let result=if topic=="audioFrame" {
            audio_frame::encode(value).and_then(|frame|registry.emit_latest_rust(ID,SERVICE,topic,&frame))
        }else if matches!(topic,"state"|"queue"|"playbackStatusChanged"){registry.emit_latest_rust(ID,SERVICE,topic,if topic=="queue"{&Value::Null}else{value})
        }else{registry.emit_rust(ID,SERVICE,topic,value)};
        if let Err(error)=result {eprintln!("[playback] event failed topic={} code={:?} message={}",topic,error.code,error.message);}
    };
}


