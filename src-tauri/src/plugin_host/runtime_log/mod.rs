//! One sink for Mono's terminal diagnostics and the optional local log plugin.
use super::{
    commands::HostState,
    gateway::Binding,
    lifecycle::Lifecycle,
    remote::{native::{Method, Methods}, registry::{Policies, Registry}},
};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    io::Write,
    path::PathBuf,
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex, Weak},
    time::Duration,
};

mod file;

pub(crate) const SERVICE: &str = "mono.log-host-service";
pub(super) const FORMER_SERVICE: &str = "mono.runtime-log-host-service";
pub(crate) const CONSUMER: &str = "mono.runtime-log";
const MAX_LINES: usize = 1_000;
const MAX_BYTES: usize = 1024 * 1024;
const MAX_LINE_BYTES: usize = 64 * 1024;
enum Capture { Off, Starting(Buffer), Running(Arc<Sink>) }
static CAPTURE: Mutex<Capture> = Mutex::new(Capture::Off);

pub(crate) fn begin_startup(db: &impl super::repository::Catalog) {
    use crate::models::plugin_host::DesiredState;
    if !super::repository::get(db, SERVICE).is_ok_and(|package| {
        package.is_none_or(|package| package.desired != DesiredState::Disabled)
    }) { return; }
    if let Ok(mut capture) = CAPTURE.lock() {
        *capture = Capture::Starting(Buffer::new());
    }
}

pub(crate) fn discard_startup() {
    if let Ok(mut capture) = CAPTURE.lock() {
        if matches!(*capture, Capture::Starting(_)) { *capture = Capture::Off; }
    }
}

fn take_startup(capture: &mut Capture) -> Buffer {
    match std::mem::replace(capture, Capture::Off) {
        Capture::Starting(buffer) => buffer,
        _ => Buffer::new(),
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Line {
    sequence: u64,
    at: i64,
    level: &'static str,
    source: &'static str,
    text: String,
}

struct Buffer {
    enabled: bool,
    epoch: String,
    sequence: u64,
    bytes: usize,
    lines: VecDeque<Line>,
}

impl Buffer {
    fn new() -> Self {
        Self { enabled: true, epoch: uuid::Uuid::new_v4().to_string(), sequence: 0, bytes: 0, lines: VecDeque::new() }
    }

    fn push(&mut self, level: &'static str, source: &'static str, text: String) -> bool {
        if !self.enabled || text.len() > MAX_LINE_BYTES { return false; }
        self.sequence += 1;
        self.bytes += text.len();
        self.lines.push_back(Line { sequence: self.sequence, at: chrono::Utc::now().timestamp_millis(), level, source, text });
        while self.lines.len() > MAX_LINES || self.bytes > MAX_BYTES {
            if let Some(line) = self.lines.pop_front() { self.bytes -= line.text.len(); }
        }
        true
    }

    fn snapshot(&self, after: Option<u64>) -> Value {
        let previous = after.filter(|after| *after <= self.sequence && self.lines.front().is_none_or(|line| *after >= line.sequence - 1));
        let entries = self.lines.iter().filter(|line| previous.is_none_or(|n| line.sequence > n)).collect::<Vec<_>>();
        json!({ "enabled": self.enabled, "epoch": self.epoch, "cursor": self.sequence, "reset": previous.is_none(), "entries": entries })
    }

    fn set_recording(&mut self, enabled: bool) {
        if self.enabled == enabled { return; }
        self.enabled = enabled;
        if !enabled {
            self.epoch = uuid::Uuid::new_v4().to_string();
            self.lines.clear();
            self.bytes = 0;
        }
    }
}

struct Sink {
    lease: Weak<AtomicBool>,
    registry: Weak<Mutex<Registry>>,
    pending: AtomicBool,
    buffer: Mutex<Buffer>,
    file: Mutex<Option<file::Writer>>,
    file_control: Mutex<()>,
    file_failed: Arc<AtomicBool>,
    logs_root: PathBuf,

}

impl Sink {
    fn live(&self) -> bool {
        self.lease.upgrade().is_some_and(|lease| lease.load(Ordering::Acquire))
    }

    fn enqueue(&self, line: Option<&Line>) {
        if let (Some(line), Ok(file)) = (line, self.file.lock()) {
            if let Some(file) = file.as_ref() { file.enqueue(line); }
        }
    }

    fn close_file(&self) {
        let writer = self.file.lock().ok().and_then(|mut file| file.take());
        if let Some(writer) = writer { writer.close(); }
    }

    fn snapshot(&self, buffer: &Buffer, after: Option<u64>) -> Value {
        let mut snapshot = buffer.snapshot(after);
        snapshot["writing"] = json!(self.file.lock().is_ok_and(|writer| writer.is_some()));
        snapshot["fileError"] = json!(self.file_failed.load(Ordering::Acquire));
        snapshot["directory"] = json!(self.logs_root.join("runtime"));
        snapshot
    }

    fn notify(self: &Arc<Self>) {
        if self.pending.swap(true, Ordering::AcqRel) { return; }
        let sink = Arc::clone(self);
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(150)).await;
            sink.pending.store(false, Ordering::Release);
            if !sink.live() { return; }
            if let Some(registry) = sink.registry.upgrade() {
                if let Ok(mut registry) = registry.lock() {
                    // Only a wake marker, on the existing authenticated event channel.
                    // A cursor query recovers every retained line even if markers coalesce.
                    let _ = registry.emit_latest_rust(SERVICE, SERVICE, "changed", &json!({}));
                }
            }
        });
    }
}

pub(crate) fn shutdown() {
    let active = CAPTURE.lock().ok().map(|mut capture| std::mem::replace(&mut *capture, Capture::Off));
    if let Some(Capture::Running(sink)) = active {
        if let Ok(_control) = sink.file_control.lock() { sink.close_file(); }
    }
}

pub(crate) fn write(level: &'static str, source: &'static str, args: std::fmt::Arguments<'_>) {
    emit(true, level, source, args);
}

#[cfg(not(test))]
pub(crate) fn terminal_line(stderr: bool, module: &'static str, args: std::fmt::Arguments<'_>) {
    let source = module.strip_prefix("mono_player_lib::plugin_host::")
        .or_else(|| module.strip_prefix("mono_player_lib::"))
        .unwrap_or(module);
    emit(stderr, "info", source, args);
}

fn emit(stderr: bool, level: &'static str, source: &'static str, args: std::fmt::Arguments<'_>) {
    let text = args.to_string();
    if stderr { let _ = writeln!(std::io::stderr().lock(), "{text}"); }
    else { let _ = writeln!(std::io::stdout().lock(), "{text}"); }
    let sink = match CAPTURE.lock() {
        Ok(mut capture) => match &mut *capture {
            Capture::Starting(buffer) => { buffer.push(level, source, text); return; }
            Capture::Running(sink) if sink.live() => sink.clone(),
            _ => return,
        },
        Err(_) => return,
    };
    let changed = sink.buffer.lock().is_ok_and(|mut buffer| {
        if !buffer.push(level, source, text) { return false; }
        sink.enqueue(buffer.lines.back());
        true
    });
    if changed { sink.notify(); }
}

fn parse_frontend_batch(input: Value) -> Result<Vec<(&'static str, String)>> {
    let invalid = || HostError::invalid("Invalid frontend log batch");
    let entries = input["entries"].as_array().filter(|items| items.len() <= 32).ok_or_else(invalid)?;
    entries.iter().map(|item| {
        let level = match item["level"].as_str() {
            Some("debug") => "debug", Some("info") => "info", Some("warn") => "warn", Some("error") => "error",
            _ => return Err(invalid()),
        };
        let text = item["text"].as_str().filter(|text| text.len() <= 8192).ok_or_else(invalid)?;
        Ok((level, text.to_owned()))
    }).collect()
}

fn unavailable() -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, "Runtime log unavailable")
}

pub(crate) fn mount(
    app: &tauri::AppHandle, state: &HostState, db: &impl super::repository::Catalog,
    life: &mut Lifecycle, registry: &mut Registry,
) -> Result<Binding> {
    let shared = Arc::new(Mutex::new(None::<Arc<Sink>>));
    let contract: Value = serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/runtime-log-remote.json")).expect("compiled log contract");
    use tauri::Manager;
    let logs_root = crate::paths::data(app.path()).map_err(|_| unavailable())?.join("logs");
    let methods = ["snapshot", "setRecording", "appendBatch", "setFileWriting"];
    let policies: Policies = [(SERVICE.into(), methods.into_iter().map(|name| (name.into(), vec!["services.call".into()])).collect())].into();
    let events: Policies = [(SERVICE.into(), [("changed".into(), vec!["services.subscribe".into()])].into())].into();
    let implementations: Methods = [(SERVICE.into(), methods.into_iter().map(|name| {
        let shared = shared.clone();
        let registry = Arc::downgrade(&state.remote_services);
        let life = Arc::downgrade(&state.lifecycle);
        let method: Method = Arc::new(move |input, context| {
            // Requires the first-party log panel, not just a generic services.call grant.
            if context.access.consumer_binding.plugin_id != CONSUMER || context.access.consumer_module != "panel" {
                return Err(HostError::new(ErrorCode::PermissionDenied, "Runtime log requires the developer panel"));
            }
            context.check()?;
            let sink = shared.lock().map_err(|_| unavailable())?.clone().filter(|value| value.live()).ok_or_else(unavailable)?;
            if name == "appendBatch" {
                let lines = parse_frontend_batch(input)?;
                let mut buffer = sink.buffer.lock().map_err(|_| unavailable())?;
                context.check()?;
                let mut accepted = 0;
                for (level, text) in lines {
                    if buffer.push(level, "frontend", text) {
                        sink.enqueue(buffer.lines.back());
                        accepted += 1;
                    }
                }
                let enabled = buffer.enabled;
                drop(buffer);
                if accepted > 0 { sink.notify(); }
                return Ok(json!({ "accepted": accepted, "enabled": enabled }));
            }
            // Serialize file transitions without holding the buffer over filesystem work.
            let _control = if matches!(name, "setRecording" | "setFileWriting") {
                Some(sink.file_control.lock().map_err(|_| unavailable())?)
            } else { None };
            if name == "setFileWriting" && input["enabled"].as_bool() == Some(true) {
                if !sink.buffer.lock().map_err(|_| unavailable())?.enabled {
                    return Err(HostError::invalid("Enable recording before writing logs"));
                }
                let already_open = sink.file.lock().map_err(|_| unavailable())?.is_some();
                if !already_open {
                    let reservation = file::Reservation::acquire()?;
                    let life = life.upgrade().ok_or_else(unavailable)?;
                    let registry = registry.upgrade().ok_or_else(unavailable)?;
                    let life = life.lock().map_err(|_| unavailable())?;
                    let registry = registry.lock().map_err(|_| unavailable())?;
                    context.check()?;
                    let stream = super::storage_files::open_record_stream(
                        sink.logs_root.clone(), "runtime", Default::default(), &life, &registry)?;
                    drop(registry);
                    drop(life);
                    context.check()?;
                    sink.file_failed.store(false, Ordering::Release);
                    *sink.file.lock().map_err(|_| unavailable())? = Some(file::Writer::start(
                        reservation, stream, sink.file_failed.clone(), sink.lease.clone())?);
                }
                let buffer = sink.buffer.lock().map_err(|_| unavailable())?;
                let snapshot = sink.snapshot(&buffer, None);
                drop(buffer);
                sink.notify();
                return Ok(snapshot);
            }
            let mut buffer = sink.buffer.lock().map_err(|_| unavailable())?;
            context.check()?;
            let changed = name != "snapshot";
            if name == "setRecording" {
                let enabled = input["enabled"].as_bool().ok_or_else(|| HostError::invalid("Recording state is required"))?;
                buffer.set_recording(enabled);
            }
            let close_file = name == "setFileWriting" || (name == "setRecording" && !buffer.enabled);
            if close_file {
                drop(buffer);
                sink.close_file();
                buffer = sink.buffer.lock().map_err(|_| unavailable())?;
            }
            let after = if !changed && input["epoch"].as_str() == Some(buffer.epoch.as_str()) { input["after"].as_u64() } else { None };
            let snapshot = sink.snapshot(&buffer, after);
            drop(buffer);
            if changed { sink.notify(); }
            Ok(snapshot)
        });
        (name.into(), method)
    }).collect())].into();
    let binding = super::remote::builtin::mount(db, life, registry, include_bytes!("manifest.json"), &json!([contract]), &policies, &events, implementations)?;
    let lease = life.authorize(&binding.plugin_id, &binding.instance_id, None)?.lease();
    let mut capture = CAPTURE.lock().map_err(|_| unavailable())?;
    let sink = Arc::new(Sink {
        lease,
        registry: Arc::downgrade(&state.remote_services),
        pending: AtomicBool::new(false),
        buffer: Mutex::new(take_startup(&mut capture)),
        file: Mutex::new(None),
        file_control: Mutex::new(()),
        file_failed: Arc::new(AtomicBool::new(false)),
        logs_root,
    });
    *shared.lock().map_err(|_| unavailable())? = Some(sink.clone());
    *capture = Capture::Running(sink);
    Ok(binding)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursor_recovers_bursts_and_detects_eviction() {
        let mut logs = Buffer::new();
        for n in 0..=MAX_LINES { assert!(logs.push("info", "scan", format!("line {n}"))); }
        assert_eq!(logs.lines.len(), MAX_LINES);
        assert_eq!(logs.snapshot(Some(0))["reset"], true);
        let delta = logs.snapshot(Some(MAX_LINES as u64));
        assert_eq!(delta["reset"], false);
        assert_eq!(delta["entries"].as_array().unwrap().len(), 1);
        assert_eq!(delta["entries"][0]["text"], format!("line {MAX_LINES}"));
        assert_eq!(logs.snapshot(Some(logs.sequence))["entries"], json!([]));
    }

    #[test]
    fn frontend_batch_preserves_level_and_text_and_rejects_bad_input() {
        use crate::plugin_host::remote::schema::Schema;
        let contract: Value = serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/runtime-log-remote.json")).unwrap();
        let schema = Schema::parse(&contract["methods"]["appendBatch"]["input"]).unwrap();
        let raw = r"C:\Music\file.flac
original error";
        let batch = json!({"entries":[{"level":"debug","text":raw},{"level":"info","text":"info"},{"level":"warn","text":"warn"},{"level":"error","text":"error"}]});
        assert!(schema.accepts(&batch));
        let lines = parse_frontend_batch(batch).unwrap();
        assert_eq!(lines[0], ("debug", raw.to_owned()));
        assert_eq!(lines.iter().map(|item| item.0).collect::<Vec<_>>(), ["debug", "info", "warn", "error"]);
        assert!(parse_frontend_batch(json!({"entries":[{"level":"bad","text":"x"}]})).is_err());
    }

    #[test]
    fn first_provider_adopts_startup_lines_without_resetting_cursor() {
        let mut startup = Buffer::new();
        assert!(startup.push("info", "startup", "worker started".into()));
        let mut capture = Capture::Starting(startup);
        let mut active = take_startup(&mut capture);
        assert!(active.push("info", "library-scan", "scan started".into()));
        let snapshot = active.snapshot(None);
        assert_eq!(snapshot["entries"][0]["text"], "worker started");
        assert_eq!(snapshot["entries"][1]["sequence"], 2);
        assert!(matches!(capture, Capture::Off));
    }

    #[test]
    fn recording_off_clears_the_session_and_never_changes_original_text() {
        let mut logs = Buffer::new();
        let raw = "[worker] Unicode 音乐 C:\\Music\nsecond line";
        logs.push("warn", "worker", raw.into());
        assert_eq!(logs.snapshot(None)["entries"][0]["text"], raw);
        let old_epoch = logs.epoch.clone();
        logs.set_recording(false);
        assert_ne!(logs.epoch, old_epoch);
        assert!(!logs.push("info", "scan", "not recorded".into()));
        assert_eq!(logs.snapshot(None)["entries"], json!([]));
        logs.set_recording(true);
        assert!(logs.push("info", "scan", "new entry".into()));
        assert_eq!(logs.snapshot(Some(1))["entries"][0]["sequence"], 2);
    }
}
