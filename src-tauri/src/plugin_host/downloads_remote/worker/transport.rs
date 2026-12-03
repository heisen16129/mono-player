use crate::workers::{
    protocol::{encode_line, WorkerMessage, WorkerRequest},
};
use std::{
    collections::HashMap,
    io::Write,
    fs::File,
    sync::{
        atomic::{AtomicU8, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

pub(crate) type Pending = Arc<Mutex<HashMap<String, mpsc::Sender<WorkerMessage>>>>;
const MAX_PENDING: usize = 32;
const QUEUED: u8 = 0;
const WRITING: u8 = 1;
const CANCELLED: u8 = 2;
type WriteTask = Box<dyn FnOnce(&Arc<Mutex<File>>) + Send>;

// One bounded writer queue keeps cancelled, not-yet-sent work bounded even
// while a request is waiting for another resource to authorize its command.
pub(crate) struct Writer {
    sender: mpsc::SyncSender<WriteTask>,
}
impl Writer {
    pub(crate) fn new(stdin: Arc<Mutex<File>>) -> Result<Self, String> {
        let (sender, receiver) = mpsc::sync_channel::<WriteTask>(MAX_PENDING);
        thread::Builder::new()
            .name("download-pipe-write".into())
            .spawn(move || {
                for write in receiver {
                    write(&stdin);
                }
            })
            .map_err(|error| error.to_string())?;
        Ok(Self { sender })
    }
    fn submit(&self, write: WriteTask) -> Result<(), String> {
        self.sender.try_send(write).map_err(|error| match error {
            mpsc::TrySendError::Full(_) => "download write queue limit reached".into(),
            mpsc::TrySendError::Disconnected(_) => "download writer is unavailable".into(),
        })
    }
}

#[derive(Debug)]
pub(crate) enum RequestFailure<E> {
    Authorization(E),
    Transport(String),
}

pub(crate) fn fail_pending(pending: &Pending, reason: &str) {
    let Ok(mut pending) = pending.lock() else {
        return;
    };
    for (id, sender) in pending.drain() {
        let _ = sender.send(WorkerMessage::Response {
            id,
            ok: false,
            payload: None,
            error: Some(reason.to_owned()),
        });
    }
}

pub(crate) fn request(
    child: &crate::plugin_host::subprocess::worker::Worker,
    writer: &Writer,
    pending: &Pending,
    request: WorkerRequest,
    timeout: Duration,
) -> Result<WorkerMessage, String> {
    match request_checked(child, writer, pending, request, timeout, || {
        Ok::<(), std::convert::Infallible>(())
    }) {
        Ok(message) => Ok(message),
        Err(RequestFailure::Transport(error)) => Err(error),
        Err(RequestFailure::Authorization(never)) => match never {},
    }
}

// A single deadline covers queuing, authorization, pipe write and response.
// The phase transition decides whether a timed-out command was ever sent.
pub(crate) fn request_checked<E: Send + 'static>(
    child: &crate::plugin_host::subprocess::worker::Worker,
    writer: &Writer,
    pending: &Pending,
    request: WorkerRequest,
    timeout: Duration,
    authorize: impl FnOnce() -> Result<(), E> + Send + 'static,
) -> Result<WorkerMessage, RequestFailure<E>> {
    if !child.is_running().map_err(RequestFailure::Transport)? {
        return Err(RequestFailure::Transport(
            "download worker is not running".into(),
        ));
    }
    let deadline = Instant::now() + timeout;
    let line = encode_line(&request).map_err(RequestFailure::Transport)?;
    if Instant::now() >= deadline {
        return Err(RequestFailure::Transport(
            "download request expired before sending".into(),
        ));
    }
    let (sender, receiver) = mpsc::channel();
    {
        let mut pending = pending
            .lock()
            .map_err(|error| RequestFailure::Transport(error.to_string()))?;
        if pending.len() >= MAX_PENDING {
            return Err(RequestFailure::Transport(
                "download request limit reached".into(),
            ));
        }
        if pending.contains_key(&request.id) {
            return Err(RequestFailure::Transport(
                "duplicate download request ID".into(),
            ));
        }
        pending.insert(request.id.clone(), sender);
    }
    let phase = Arc::new(AtomicU8::new(QUEUED));
    let result = (|| {
        let (written, write_result) = mpsc::sync_channel(1);
        let waiting = Arc::clone(pending);
        let id = request.id.clone();
        let writing = Arc::clone(&phase);
        writer
            .submit(Box::new(move |stdin| {
                let result = (|| {
                    let mut stdin = stdin
                        .lock()
                        .map_err(|error| RequestFailure::Transport(error.to_string()))?;
                    if Instant::now() >= deadline
                        || writing.load(Ordering::Acquire) == CANCELLED
                        || !waiting
                            .lock()
                            .map_err(|error| RequestFailure::Transport(error.to_string()))?
                            .contains_key(&id)
                    {
                        return Err(RequestFailure::Transport(
                            "download request expired before sending".into(),
                        ));
                    }
                    authorize().map_err(RequestFailure::Authorization)?;
                    if Instant::now() >= deadline
                        || writing
                            .compare_exchange(QUEUED, WRITING, Ordering::AcqRel, Ordering::Acquire)
                            .is_err()
                    {
                        return Err(RequestFailure::Transport(
                            "download request expired before sending".into(),
                        ));
                    }
                    stdin
                        .write_all(line.as_bytes())
                        .and_then(|_| stdin.flush())
                        .map_err(|error| RequestFailure::Transport(error.to_string()))
                })();
                let _ = written.send(result);
            }))
            .map_err(RequestFailure::Transport)?;
        write_result
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .map_err(|_| {
                RequestFailure::Transport("download pipe write deadline exceeded".into())
            })??;
        let response = receiver
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .map_err(|_| RequestFailure::Transport("download response deadline exceeded".into()))?;
        if Instant::now() >= deadline {
            return Err(RequestFailure::Transport(
                "download response deadline exceeded".into(),
            ));
        }
        Ok(response)
    })();
    if result.is_err() {
        // CAS prevents a queued writer from starting after this cancellation.
        let already_writing = phase
            .compare_exchange(QUEUED, CANCELLED, Ordering::AcqRel, Ordering::Acquire)
            .is_err();
        if already_writing && matches!(result, Err(RequestFailure::Transport(_))) {
            let _=child.kill();
            fail_pending(
                pending,
                "download transport stopped; result may be uncertain",
            );
        }
    }
    if let Ok(mut pending) = pending.lock() {
        pending.remove(&request.id);
    }
    result
}
