//! Explicit Remote surface for the compiled playback business service.
pub(crate) mod repository;
pub(crate) mod player;
pub(crate) mod audio;
pub(crate) mod behavior;
pub(crate) mod operations;
mod audio_frame;
mod spectrum;
mod onset;
pub(crate) mod clock_signal;
use super::{gateway::Binding, lifecycle::Lifecycle, remote::{native::Methods, registry::{Policies, Registry}}};
use crate::models::plugin_host::Result;
use serde_json::Value;
pub(crate) use super::remote::builtin::Backend;

pub(crate) const ID: &str = "mono.playback-host-service";
pub(crate) const SERVICE: &str = ID;
const MANIFEST: &[u8] = include_bytes!("package.json");
pub(crate) const METHODS: &[(&str, &str)] = &[
    ("playTrackById", "playback.trackById"),
    ("readCurrent", "playback.current"),
    ("readAnalysisAudio", "playback.analysisAudio"),
    ("readCurrentPcm", "playback.currentPcm"),
    ("readPlaybackBar", "playback.bar"),
    ("isPlaying", "playback.isPlaying"),
    ("readState", "playback.state"),
    ("readBehavior", "playback.behavior.read"),
    ("updateBehavior", "playback.behavior.update"),
    ("togglePlayback", "playback.toggle"),
    ("pause", "playback.pause"),
    ("stop", "playback.stop"),
    ("seek", "playback.seek"),
    ("seekForward", "playback.seek.forward"),
    ("seekBackward", "playback.seek.backward"),
    ("setSpeed", "playback.speed"),
    ("speedUp", "playback.speed.up"),
    ("speedDown", "playback.speed.down"),
    ("toggleSpeed", "playback.speed.toggle"),
    ("resetSpeed", "playback.speed.reset"),
    ("resume", "playback.resume"),
    ("play", "playback.play"),
    ("changeQuality", "playback.quality"),
    ("readSession", "playback.session"),
];
fn contract() -> Value {
    serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/playback-remote.json")).expect("compiled playback contract")
}

fn policies() -> Policies {
    [(SERVICE.into(),METHODS.iter().map(|(name,_)|{
        let permissions:&[&str]=match *name {
            "readCurrent"|"readPlaybackBar"|"isPlaying"|"readState"|"readSession" => &["services.call","playback.read"],
            "readAnalysisAudio"|"readCurrentPcm" => &["services.call","playback.analysis.read"],
            "readBehavior" => &["services.call","settings.read"],
            "updateBehavior" => &["services.call","settings.write"],
            "togglePlayback"|"pause"|"stop"|"seek"|"seekForward"|"seekBackward"|"setSpeed"|"speedUp"|"speedDown"|"toggleSpeed"|"resetSpeed" => &["services.call","playback.control"],
            "playTrackById" => &["services.call","library.read","playback.read","playback.control","playback.queue.write"],
            "resume"|"play"|"changeQuality" => &["services.call","playback.read","playback.control","playback.queue.write"],
            _=>unreachable!("compiled playback method"),
        };
        ((*name).into(),permissions.iter().map(|permission|(*permission).into()).collect())
    }).collect())].into()
}
pub(crate) const EVENTS: &[(&str,&str)] = &[
    ("ended","playback.read"), ("error","playback.read"),
    ("advanced","playback.read"), ("coverChanged","playback.read"),
    ("state","playback.read"), ("clockChanged","playback.read"),
    ("playbackStatusChanged","playback.read"),
    ("audioFrame","playback.read"),
    ("spectrum","playback.read"),
    ("behaviorChanged","settings.read"),
];
fn event_policies()->Policies {
    [(SERVICE.into(),EVENTS.iter().map(|(topic,permission)|{
        ((*topic).into(),vec!["services.subscribe".into(),(*permission).into()])
    }).collect())].into()
}
pub(crate) fn mount(app:&tauri::AppHandle,db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,implementations:Methods)->Result<Binding>{
    behavior::initialize(app)?;
    super::remote::builtin::mount(db,life,registry,MANIFEST,&serde_json::json!([contract()]),&policies(),&event_policies(),implementations)
}
pub(crate) fn implementations(app:&tauri::AppHandle,backend:Backend)->Methods{
    super::remote::builtin::service_implementations(app,backend,SERVICE,METHODS)
}

pub(crate) fn has_event(topic:&str)->bool { EVENTS.iter().any(|(name,_)|*name==topic) }
pub(crate) fn emit(app:&tauri::AppHandle,topic:&str,value:&Value) {
    use tauri::Manager;
    let Some(host)=app.try_state::<super::commands::HostState>() else{return;};
    if let Ok(mut registry)=host.remote_services.lock() {
        let result=if topic=="audioFrame" {
            audio_frame::encode(value).and_then(|frame|registry.emit_latest_rust(ID,SERVICE,topic,&frame))
        }else if matches!(topic,"state"|"clockChanged"|"playbackStatusChanged"|"behaviorChanged"){registry.emit_latest_rust(ID,SERVICE,topic,value)
        }else{registry.emit_rust(ID,SERVICE,topic,value)};
        if let Err(error)=result {super::runtime_log::write("warn", "playback", format_args!("[playback] event failed topic={} code={:?} message={}",topic,error.code,error.message));}
    };
}



fn emit_spectrum(
    app: &tauri::AppHandle,
    frame: Option<&player::AudioFrameSnapshot>,
    position: f64,
    detector: &mut onset::OnsetDetector,
) {
    use tauri::Manager;
    let Some(host) = app.try_state::<super::commands::HostState>() else { return; };
    let Ok(mut registry) = host.remote_services.lock() else { return; };
    let Some(binding) = registry.rust_provider_binding(ID, SERVICE) else { return; };
    let counts = registry.spectrum_band_counts(&binding, SERVICE);
    if counts.is_empty() || frame.is_none() { *detector = onset::OnsetDetector::default(); }
    if counts.is_empty() { return; }
    let spectrum = frame.and_then(|frame| spectrum::Spectrum::analyze(&frame.samples, frame.sample_rate));
    let onset = spectrum.as_ref().and_then(|spectrum|
        detector.update(spectrum.onset_levels(), position, std::time::Instant::now())
    );
    for count in counts {
        let bands = spectrum.as_ref().map_or_else(|| serde_json::json!([]), |spectrum| spectrum.bands(count));
        let mut payload = serde_json::json!({ "bands": bands });
        if let Some(onset) = onset { payload["onset"] = serde_json::json!(onset); }
        let _ = registry.emit_spectrum(&binding, SERVICE, count, &payload);
    }
}
