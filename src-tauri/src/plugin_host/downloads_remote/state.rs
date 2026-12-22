use std::sync::{mpsc, Mutex};

type Job = Box<dyn FnOnce() + Send>;

pub(crate) struct DownloadState {
    pub(crate) download_mutation: Mutex<()>,
    jobs: mpsc::Sender<Job>,
}
impl DownloadState {
    pub(crate) fn new() -> std::io::Result<Self> {
        let (jobs, receiver) = mpsc::channel::<Job>();
        std::thread::Builder::new().name("download-queue".into()).spawn(move || {
            for job in receiver {
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(job));
            }
        })?;
        Ok(Self { download_mutation: Mutex::new(()), jobs })
    }
    pub(crate) fn submit(&self, job: impl FnOnce() + Send + 'static) -> Result<(), String> {
        self.jobs.send(Box::new(job)).map_err(|_| "Download queue is unavailable".into())
    }
}
