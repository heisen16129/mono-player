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

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    #[test]
    fn accepts_more_tasks_while_first_task_is_blocked() {
        let state=DownloadState::new().unwrap();
        let (release,wait)=mpsc::channel();let (events,received)=mpsc::channel();
        let first=events.clone();
        state.submit(move|| { first.send(1).unwrap();wait.recv().unwrap();first.send(2).unwrap(); }).unwrap();
        assert_eq!(received.recv_timeout(Duration::from_secs(2)).unwrap(),1);
        state.submit(move|| {events.send(3).unwrap();}).unwrap();
        assert!(received.try_recv().is_err());
        release.send(()).unwrap();
        assert_eq!(received.recv_timeout(Duration::from_secs(2)).unwrap(),2);
        assert_eq!(received.recv_timeout(Duration::from_secs(2)).unwrap(),3);
    }
}
