use super::{unavailable, Line};
use crate::{models::plugin_host::Result, plugin_host::storage_files::RecordStream};
use crate::models::plugin_host::{ErrorCode, HostError};
use std::{
    sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc, Weak},
    thread,
    time::{Duration, Instant},
};

static BUSY: AtomicBool = AtomicBool::new(false);
pub(super) struct Reservation;
impl Reservation {
    pub(super) fn acquire() -> Result<Self> {
        BUSY.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map(|_| Self)
            .map_err(|_| HostError::new(ErrorCode::Conflict, "Previous log file is still closing"))
    }
}
impl Drop for Reservation {
    fn drop(&mut self) { BUSY.store(false, Ordering::Release); }
}

/// The log path sends to a bounded queue, never doing filesystem I/O there.
pub(super) struct Writer {
    queue: mpsc::SyncSender<Line>,
    failure: Arc<AtomicBool>,
    worker: thread::JoinHandle<()>,
}
impl Writer {
    pub fn start(reservation: Reservation, mut stream: RecordStream, failure: Arc<AtomicBool>, lease: Weak<AtomicBool>) -> Result<Self> {
        let (queue, jobs) = mpsc::sync_channel::<Line>(128);
        let worker_failure = failure.clone();
        let worker = thread::Builder::new().name("mono-runtime-log-file".into()).spawn(move || {
            let _reservation = reservation;
            let flush_every = Duration::from_secs(1);
            let mut last_flush = Instant::now();
            let mut dirty = false;
            while lease.upgrade().is_some_and(|lease| lease.load(Ordering::Acquire)) {
                match jobs.recv_timeout(flush_every.saturating_sub(last_flush.elapsed())) {
                    Ok(line) => {
                        if serde_json::to_value(&line).ok().is_none_or(|value| stream.append(&value).is_err()) {
                            worker_failure.store(true, Ordering::Release);
                        } else { dirty = true; }
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
                if last_flush.elapsed() >= flush_every {
                    if dirty && stream.flush(false).is_err() { worker_failure.store(true, Ordering::Release); }
                    dirty = false;
                    last_flush = Instant::now();
                }
            }
            if stream.close().is_err() { worker_failure.store(true, Ordering::Release); }
        }).map_err(|_| unavailable())?;
        Ok(Self { queue, failure, worker })
    }

    pub fn close(self) {
        drop(self.queue);
        let _ = self.worker.join();
    }

    pub fn enqueue(&self, line: &Line) {
        if self.queue.try_send(line.clone()).is_err() { self.failure.store(true, Ordering::Release); }
    }
}
