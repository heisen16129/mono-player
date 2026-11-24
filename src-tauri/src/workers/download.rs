mod transport;
pub(crate) use transport::RequestFailure;
pub(crate) fn inactive_control(message:&crate::workers::protocol::WorkerMessage,run:&str)->bool{
    matches!(message,crate::workers::protocol::WorkerMessage::Response{ok:false,payload:Some(payload),..} if payload["inactive"]==true && payload["taskId"].as_str()==Some(run))
}
use crate::{
    downloads::{
        download_online_track_blocking_with_progress, DownloadQueueEvent,
        ResolvedDownloadTrackRequest,
    },
    workers::manager::{WorkerProcess, WorkerProcessParts},
    workers::protocol::{decode_request, encode_line, methods, WorkerMessage, WorkerRequest},
    workers::DOWNLOAD_WORKER_FLAG,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{self, BufRead, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;


pub(crate) struct DownloadWorkerState {
    writer: transport::Writer,
    pending: Arc<Mutex<HashMap<String, mpsc::Sender<WorkerMessage>>>>,
    child: crate::plugin_host::subprocess::worker::Worker,
    native_media:Arc<Mutex<HashMap<String,crate::plugin_host::remote::media_cache::Asset>>>,
}

impl Drop for DownloadWorkerState {
    fn drop(&mut self){self.child.stop(std::time::Duration::from_secs(2));}
}

impl DownloadWorkerState {
    pub(crate) fn start(app: tauri::AppHandle) -> Result<Self, String> {
        use tauri::Manager;
        let parts = start_download_worker_parts(&app.state::<crate::plugin_host::commands::HostState>().subprocess)?;
        let child=parts.child;
        let writer=transport::Writer::new(Arc::new(Mutex::new(parts.stdin)))?;
        let pending = Arc::new(Mutex::new(HashMap::new()));
        let native_media=Arc::new(Mutex::new(HashMap::new()));
        start_download_reader(app, parts.stdout, Arc::clone(&pending),Arc::clone(&native_media));
        let state = Self {
            writer,
            pending,
            child,
            native_media,
        };
        state.expect_startup()?;
        Ok(state)
    }

    pub(crate) fn control_checked<E:Send+'static>(
        &self, task_id:&str, action:&str, timeout:std::time::Duration,
        authorize:impl FnOnce()->Result<(),E>+Send+'static,
    )->Result<WorkerMessage,RequestFailure<E>> {
        transport::request_checked(&self.child,&self.writer,&self.pending,WorkerRequest {
            id:format!("download-control-{}",uuid::Uuid::new_v4()),
            method:"download.control".into(),payload:json!({"taskId":task_id,"action":action}),
        },timeout,authorize)
    }

    pub(crate) fn enqueue_media_checked<E:Send+'static>(&self,run:String,request:ResolvedDownloadTrackRequest,paused:bool,timeout:std::time::Duration,asset:Option<crate::plugin_host::remote::media_cache::Asset>,authorize:impl FnOnce()->Result<(),E>+Send+'static)->Result<WorkerMessage,RequestFailure<E>>{
        if let Some(asset)=asset{let media=request.native_media.as_ref().ok_or_else(||RequestFailure::Transport("Missing native media receipt".into()))?;if asset.path().map_err(|_|RequestFailure::Transport("Media expired".into()))?!=media.path || asset.receipt.bytes as u64!=media.bytes || asset.receipt.sha256!=media.sha256{return Err(RequestFailure::Transport("Native media receipt changed".into()));}self.native_media.lock().map_err(|_|RequestFailure::Transport("Media ownership is unavailable".into()))?.insert(run.clone(),asset);}else if request.native_media.is_some(){return Err(RequestFailure::Transport("Missing native media owner".into()));}
        let result=self.send_enqueue(run.clone(),request,paused,timeout,authorize);
        if matches!(&result,Err(RequestFailure::Authorization(_))|Ok(WorkerMessage::Response{ok:false,..})){if let Ok(mut media)=self.native_media.lock(){media.remove(&run);}}
        result
    }
    fn send_enqueue<E:Send+'static>(&self,run:String,request:ResolvedDownloadTrackRequest,paused:bool,timeout:std::time::Duration,authorize:impl FnOnce()->Result<(),E>+Send+'static)->Result<WorkerMessage,RequestFailure<E>>{
        transport::request_checked(&self.child,&self.writer,&self.pending,WorkerRequest{
            id:format!("download-enqueue-{run}"),method:methods::DOWNLOAD_ENQUEUE.into(),
            payload:json!({"taskId":run,"request":request,"paused":paused}),
        },timeout,authorize)
    }

    fn expect_startup(&self) -> Result<(), String> {
        let request = WorkerRequest {
            id: "download-worker-startup".to_string(),
            method: methods::WORKER_PING.to_string(),
            payload: json!({ "source": "tauri-setup" }),
        };
        match self.request(request)? {
            WorkerMessage::Response { ok: true, .. } => Ok(()),
            WorkerMessage::Response {
                error: Some(error), ..
            } => Err(error),
            message => Err(format!(
                "unexpected download worker startup response: {message:?}"
            )),
        }
    }

    fn request(&self, request: WorkerRequest) -> Result<WorkerMessage, String> {
        transport::request(&self.child,&self.writer,&self.pending,request,std::time::Duration::from_secs(30))
    }

}

fn start_download_worker_parts(service:&Arc<crate::plugin_host::subprocess::service::Service>) -> Result<WorkerProcessParts, String> {
    WorkerProcess::spawn_current_exe_parts(service,"download", DOWNLOAD_WORKER_FLAG, &[])
}

fn start_download_reader(
    app: tauri::AppHandle,
    mut stdout: std::io::BufReader<std::fs::File>,
    pending: Arc<Mutex<HashMap<String, mpsc::Sender<WorkerMessage>>>>,
    native_media:Arc<Mutex<HashMap<String,crate::plugin_host::remote::media_cache::Asset>>>,
) {
    thread::spawn(move || loop {
        let mut line = String::new();
        let Ok(bytes_read) = stdout.read_line(&mut line) else {
            fail_pending_download_requests(&pending);
            crate::download_records::worker_stopped(&app);
            break;
        };
        if bytes_read == 0 {
            fail_pending_download_requests(&pending);
            crate::download_records::worker_stopped(&app);
            break;
        }
        let Ok(message) = crate::workers::protocol::decode_message(line.trim_end()) else {
            continue;
        };
        match message {
            WorkerMessage::Response { ref id, .. } => {
                if let WorkerMessage::Response{ok:true,payload:Some(payload),..}=&message {
                    if payload.get("controlled").and_then(Value::as_bool)==Some(true) {
                        if let (Some(run),Some(action @ ("pause"|"resume")))=(payload["taskId"].as_str(),payload["action"].as_str()) {
                            crate::download_records::control::acknowledged_control(&app,run,action);
                        }
                    }
                }
                let sender = pending
                    .lock()
                    .ok()
                    .and_then(|mut pending| pending.remove(id));
                if let Some(sender) = sender {
                    let _ = sender.send(message);
                }
            }
            event => {if let WorkerMessage::Event{name,payload}=&event{if name==methods::DOWNLOAD_EVENT && matches!(payload["status"].as_str(),Some("downloaded"|"failed")){if let Some(run)=payload["taskId"].as_str(){if let Ok(mut media)=native_media.lock(){media.remove(run);}}}}emit_worker_event(&app, event)},
        }
    });
}

fn fail_pending_download_requests(
    pending: &Arc<Mutex<HashMap<String, mpsc::Sender<WorkerMessage>>>>,
) {
    transport::fail_pending(pending,"download worker closed stdout");
}

fn emit_worker_event(app: &tauri::AppHandle, message: WorkerMessage) {
    let WorkerMessage::Event { name, payload } = message else {
        return;
    };
    if name != methods::DOWNLOAD_EVENT {
        return;
    }
    if let Ok(event) = serde_json::from_value::<DownloadQueueEvent>(payload) {
        crate::download_records::handle_event(app, event);
    }
}

pub(crate) fn run() -> Result<(), String> {
    let stdin = io::stdin();
    let stdout = Arc::new(Mutex::new(io::stdout()));
    let started_at_ms = crate::workers::worker_started_at_ms();
    let controls = Arc::new(super::download_control::Controls::default());
    let queue_sender = start_worker_download_queue(Arc::clone(&stdout), controls.clone());

    for line in stdin.lock().lines() {
        let line = line.map_err(|err| err.to_string())?;
        if line.trim().is_empty() {
            continue;
        }

        let response = match decode_request(&line) {
            Ok(request) => {
                let request_id = request.id.clone();
                match handle_request(&queue_sender, &controls, request, started_at_ms) {
                    Ok(response) => response,
                    Err(error) => WorkerMessage::Response {
                        id: request_id,
                        ok: false,
                        payload: None,
                        error: Some(error),
                    },
                }
            }
            Err(error) => WorkerMessage::Response {
                id: "invalid-request".to_string(),
                ok: false,
                payload: None,
                error: Some(error),
            },
        };
        let should_shutdown = matches!(
            &response,
            WorkerMessage::Response {
                ok: true,
                payload: Some(payload),
                ..
            } if payload.get("shutdown").and_then(Value::as_bool) == Some(true)
        );

        write_shared_message(&stdout, &response)?;

        if should_shutdown {
            break;
        }
    }

    Ok(())
}

fn handle_request(
    queue_sender: &mpsc::SyncSender<DownloadTrackPayload>,
    controls: &super::download_control::Controls,
    request: WorkerRequest,
    started_at_ms: u128,
) -> Result<WorkerMessage, String> {
    match request.method.as_str() {
        methods::WORKER_PING => Ok(WorkerMessage::Response {
            id: request.id,
            ok: true,
            payload: Some(json!({ "pong": true, "worker": "download" })),
            error: None,
        }),
        methods::WORKER_SHUTDOWN => Ok(WorkerMessage::Response {
            id: request.id,
            ok: true,
            payload: Some(json!({ "shutdown": true })),
            error: None,
        }),
        methods::WORKER_HEALTH => Ok(WorkerMessage::Response {
            id: request.id,
            ok: true,
            payload: Some(crate::workers::worker_health_payload(
                "download",
                started_at_ms,
            )),
            error: None,
        }),
        "download.control" => {
            let id = request.payload["taskId"].as_str().ok_or("Missing task ID")?;
            let action = request.payload["action"].as_str().ok_or("Missing action")?;
            if !matches!(action, "pause" | "resume" | "cancel") { return Err("Invalid download control".into()); }
            if !controls.set_existing(id,action){return Ok(WorkerMessage::Response{id:request.id,ok:false,payload:Some(json!({"inactive":true,"taskId":id})),error:Some("Download task is no longer active".into())});}
            Ok(WorkerMessage::Response { id: request.id, ok: true, payload: Some(json!({"controlled":true,"taskId":id,"action":action})), error: None })
        }
        methods::DOWNLOAD_ENQUEUE => {
            let payload = serde_json::from_value::<DownloadTrackPayload>(request.payload)
                .map_err(|err| err.to_string())?;
            let task_id=payload.task_id.clone();
            let control=controls.get(&task_id);if payload.paused{control.set("pause");}
            if let Err(error)=queue_sender.try_send(payload){controls.remove(&task_id);return Err(error.to_string());}
            Ok(WorkerMessage::Response {
                id: request.id,
                ok: true,
                payload: Some(json!({ "queued": true })),
                error: None,
            })
        }
        method => Ok(WorkerMessage::Response {
            id: request.id,
            ok: false,
            payload: None,
            error: Some(format!("unsupported download worker method: {method}")),
        }),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DownloadTrackPayload {
    task_id: String,
    request: ResolvedDownloadTrackRequest,
    #[serde(default)]
    paused:bool,
}

fn start_worker_download_queue(
    stdout: Arc<Mutex<io::Stdout>>,
    controls: Arc<super::download_control::Controls>,
) -> mpsc::SyncSender<DownloadTrackPayload> {
    let (sender, receiver) = mpsc::sync_channel::<DownloadTrackPayload>(32);
    thread::spawn(move || {
        for payload in receiver {
            let task_id = payload.task_id.clone();
            if let Err(error) = catch_unwind(AssertUnwindSafe(|| {
                let _ = download_track(&stdout, "download-queued".to_string(), payload, controls.get(&task_id),&controls);
            })) {
                let _ = write_shared_download_event(
                    &stdout,
                    &task_id,
                    "failed",
                    0,
                    None,
                    None,
                    Some(format!("download task panicked: {}", panic_message(error))),
                );
            }
            controls.remove(&task_id);
        }
    });
    sender
}

fn panic_message(error: Box<dyn std::any::Any + Send>) -> String {
    if let Some(message) = error.downcast_ref::<&str>() {
        return (*message).to_string();
    }
    if let Some(message) = error.downcast_ref::<String>() {
        return message.clone();
    }
    "unknown panic".to_string()
}

fn download_track(
    stdout: &Arc<Mutex<io::Stdout>>,
    request_id: String,
    payload: DownloadTrackPayload,
    control: Arc<super::download_control::Control>,
    controls:&super::download_control::Controls,
) -> WorkerMessage {
    let mut last_progress = 0;
    let task_id = payload.task_id;
    let _ = write_shared_download_event(stdout, &task_id, "downloading", 0, None, None, None);

    let result = control.wait().and_then(|_| download_online_track_blocking_with_progress(payload.request, |progress| {
        control.wait()?;
        if progress == last_progress {
            return Ok(());
        }
        last_progress = progress;
        let _ = write_shared_download_event(
            stdout,
            &task_id,
            "downloading",
            progress,
            None,
            None,
            None,
        );
        Ok(())
    }));

    // A terminal event must not expose a still-controllable completed task.
    controls.remove(&task_id);
    match result {
        Ok(result) => {
            let _ = write_shared_download_event(
                stdout,
                &task_id,
                "downloaded",
                100,
                Some(result.file_path.clone()),
                result.lyrics_path.clone(),
                result.warning.clone(),
            );
            WorkerMessage::Response {
                id: request_id,
                ok: true,
                payload: Some(json!(result)),
                error: None,
            }
        }
        Err(error) => {
            let _ = write_shared_download_event(
                stdout,
                &task_id,
                "failed",
                last_progress,
                None,
                None,
                Some(error.clone()),
            );
            WorkerMessage::Response {
                id: request_id,
                ok: false,
                payload: None,
                error: Some(error),
            }
        }
    }
}

fn write_download_event<W: Write>(
    stdout: &mut W,
    task_id: &str,
    status: &str,
    progress: u8,
    file_path: Option<String>,
    lyrics_path: Option<String>,
    error: Option<String>,
) -> Result<(), String> {
    write_message(
        stdout,
        &WorkerMessage::Event {
            name: methods::DOWNLOAD_EVENT.to_string(),
            payload: json!(DownloadQueueEvent {
                task_id: task_id.to_string(),
                status: status.to_string(),
                progress,
                file_path,
                lyrics_path,
                error,
            }),
        },
    )
}

fn write_shared_download_event(
    stdout: &Arc<Mutex<io::Stdout>>,
    task_id: &str,
    status: &str,
    progress: u8,
    file_path: Option<String>,
    lyrics_path: Option<String>,
    error: Option<String>,
) -> Result<(), String> {
    let mut stdout = stdout.lock().map_err(|err| err.to_string())?;
    write_download_event(
        &mut *stdout,
        task_id,
        status,
        progress,
        file_path,
        lyrics_path,
        error,
    )
}

fn write_shared_message(
    stdout: &Arc<Mutex<io::Stdout>>,
    message: &WorkerMessage,
) -> Result<(), String> {
    let mut stdout = stdout.lock().map_err(|err| err.to_string())?;
    write_message(&mut *stdout, message)
}

fn write_message<W: Write>(stdout: &mut W, message: &WorkerMessage) -> Result<(), String> {
    let encoded = encode_line(message)?;
    stdout
        .write_all(encoded.as_bytes())
        .and_then(|_| stdout.flush())
        .map_err(|err| err.to_string())
}


