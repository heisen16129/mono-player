use crate::workers::protocol::{decode_message, encode_line, WorkerMessage, WorkerRequest};
use std::{
    io::{BufRead, BufReader, Write},
    fs::File,
    sync::mpsc::{self, Receiver},
    thread,
    time::{Duration, Instant},
};

pub(crate) struct WorkerProcess {
    child: crate::plugin_host::subprocess::worker::Worker,
    stdin: Option<File>,
    stdout: WorkerOutput,
}

enum WorkerOutput {
    Closed,
    Timed(Receiver<Result<String, String>>, Duration),
}

pub(crate) struct WorkerProcessParts {
    pub(crate) child: crate::plugin_host::subprocess::worker::Worker,
    pub(crate) stdin: File,
    pub(crate) stdout: BufReader<File>,
}

impl WorkerProcess {
    pub(crate) fn spawn_current_exe_timed(
        service:&std::sync::Arc<crate::plugin_host::subprocess::service::Service>,
        worker: &'static str,
        flag: &str,
        args: &[String],
        timeout: Duration,
    ) -> Result<Self, String> {
        let parts = Self::spawn_current_exe_parts(service,worker, flag, args)?;
        Self::from_parts(parts,timeout)
    }
    pub(crate) fn spawn_current_exe_timed_owned(service:&std::sync::Arc<crate::plugin_host::subprocess::service::Service>,worker:&'static str,flag:&str,args:&[String],timeout:Duration,alive:std::sync::Arc<dyn Fn()->bool+Send+Sync>)->Result<Self,String>{
        Self::from_parts(Self::spawn_parts_owned(service,worker,flag,args,alive)?,timeout)
    }
    fn from_parts(parts:WorkerProcessParts,timeout:Duration)->Result<Self,String>{
        let (sender, receiver) = mpsc::sync_channel(8);
        thread::spawn(move || {
            for line in parts.stdout.lines() {
                if sender
                    .send(line.map_err(|error| error.to_string()))
                    .is_err()
                {
                    break;
                }
            }
        });
        Ok(Self {
            child: parts.child,
            stdin: Some(parts.stdin),
            stdout: WorkerOutput::Timed(receiver, timeout),
        })
    }

    pub(crate) fn spawn_current_exe_parts(
        service:&std::sync::Arc<crate::plugin_host::subprocess::service::Service>,
        worker: &'static str,
        worker_flag: &str,
        args: &[String],
    ) -> Result<WorkerProcessParts, String> {
        Self::spawn_parts_owned(service,worker,worker_flag,args,std::sync::Arc::new(||true))
    }
    fn spawn_parts_owned(service:&std::sync::Arc<crate::plugin_host::subprocess::service::Service>,worker:&'static str,worker_flag:&str,args:&[String],alive:std::sync::Arc<dyn Fn()->bool+Send+Sync>)->Result<WorkerProcessParts,String>{
        let exe = std::env::current_exe().map_err(|err| err.to_string())?;
        let launch=crate::plugin_host::subprocess::worker::Launch {
            plugin_id:format!("mono.worker.{worker}"),instance_id:uuid::Uuid::new_v4().to_string(),executable:exe,
            args:std::iter::once(worker_flag.to_string()).chain(args.iter().cloned()).collect(),
            cwd:std::env::current_dir().map_err(|error|error.to_string())?,environment:None,plugin_memory_mib:None,timeout:Duration::from_secs(10),
        };
        let pipes=service.launch(launch,alive)?;
        let child=pipes.child;let stdin=pipes.stdin;let stdout=pipes.stdout;
        {
            let stderr=pipes.stderr;
            thread::spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) {
                        crate::plugin_host::runtime_log::write("info", worker, format_args!("{}", serde_json::json!({ "worker": worker, "log": value })));
                    } else {
                        crate::plugin_host::runtime_log::write("warn", worker, format_args!(
                            "{}",
                            serde_json::json!({
                                "target": "worker-stderr",
                                "worker": worker,
                                "message": trimmed,
                            })
                        ));
                    }
                }
            });
        }

        Ok(WorkerProcessParts {
            child,
            stdin,
            stdout: BufReader::new(stdout),
        })
    }

    pub(crate) fn request(&mut self, request: &WorkerRequest) -> Result<WorkerMessage, String> {
        self.request_until_response(request, |_| Ok(()))
    }

    pub(crate) fn request_until_response<F>(
        &mut self,
        request: &WorkerRequest,
        mut on_event: F,
    ) -> Result<WorkerMessage, String>
    where
        F: FnMut(WorkerMessage) -> Result<(), String>,
    {
        self.send_request(request)?;
        self.receive_response(&request.id, &mut on_event)
    }

    pub(crate) fn send_request(&mut self, request: &WorkerRequest) -> Result<(), String> {
        let line = encode_line(request)?;
        let result = self
            .stdin
            .as_mut()
            .ok_or("worker stdin is unavailable")?
            .write_all(line.as_bytes())
            .and_then(|_| self.stdin.as_mut().unwrap().flush())
            .map_err(|error| error.to_string());
        if result.is_err() {
            self.stop();
        }
        result
    }

    // Large inert preparation frames must never block the host indefinitely.
    // The writer owns only stdin, leaving this thread able to kill the child
    // on timeout and unblock the pipe. Call this outside lifecycle locks.
    pub(crate) fn send_request_timed(
        &mut self,
        request: &WorkerRequest,
        timeout: Duration,
    ) -> Result<(), String> {
        let deadline=Instant::now()+timeout;
        let line = encode_line(request)?;
        if Instant::now()>=deadline{self.stop();return Err("worker write deadline exceeded".into());}
        let mut stdin = self.stdin.take().ok_or("worker stdin is unavailable")?;
        let (sender, receiver) = mpsc::sync_channel(1);
        thread::spawn(move || {
            let result = stdin
                .write_all(line.as_bytes())
                .and_then(|_| stdin.flush())
                .map_err(|error| error.to_string());
            let _ = sender.send((stdin, result));
        });
        match receiver.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
            Ok((stdin, result)) => {
                self.stdin = Some(stdin);
                if result.is_err() {
                    self.stop();
                }
                result
            }
            Err(_) => {
                self.stop();
                Err("worker write deadline exceeded".into())
            }
        }
    }

    pub(crate) fn receive_response(
        &mut self,
        id: &str,
        on_event: impl FnMut(WorkerMessage) -> Result<(), String>,
    ) -> Result<WorkerMessage, String> {
        let result = receive_response(&mut self.stdout, id, on_event);
        if result.is_err() {
            self.stop();
        }
        result
    }

    pub(crate) fn is_running(&mut self) -> Result<bool, String> {
        self.child.is_running()
    }

    pub(crate) fn id(&self) -> u32 {
        self.child.id()
    }

    pub(crate) fn control(&self)->crate::plugin_host::subprocess::worker::Control{self.child.control()}

    pub(crate) fn stop(&mut self) {
        self.stdout = WorkerOutput::Closed;
        let _ = self.child.stop(Duration::from_secs(2));
    }
    pub(crate) fn stop_confirmed(&mut self)->bool{self.stdout=WorkerOutput::Closed;self.stdin.take();self.child.stop(Duration::from_secs(2))}
}

fn receive_response(
    stdout: &mut WorkerOutput,
    id: &str,
    mut on_event: impl FnMut(WorkerMessage) -> Result<(), String>,
) -> Result<WorkerMessage, String> {
    let deadline = match stdout {
        WorkerOutput::Timed(_, timeout) => Some(Instant::now() + *timeout),
        _ => None,
    };
    receive_response_until(stdout,id,&mut on_event,deadline,||Ok(()))
}

fn receive_response_until(stdout:&mut WorkerOutput,id:&str,mut on_event:impl FnMut(WorkerMessage)->Result<(),String>,deadline:Option<Instant>,mut allowed:impl FnMut()->Result<(),String>)->Result<WorkerMessage,String> {
    loop {
        allowed()?;
        if deadline.is_some_and(|deadline| Instant::now() >= deadline) {
            return Err("worker response deadline exceeded".into());
        }
        let response = match stdout {
            WorkerOutput::Closed => return Err("worker is stopped".into()),
            WorkerOutput::Timed(receiver, _) => match receiver
                .recv_timeout(deadline.unwrap().saturating_duration_since(Instant::now()).min(Duration::from_millis(50)))
            {
                Ok(line) => line?,
                Err(mpsc::RecvTimeoutError::Timeout)=>continue,
                Err(error) => return Err(format!("worker response unavailable: {error}")),
            },
        };

        let message = decode_message(response.trim_end())?;
        match message {
            WorkerMessage::Response {
                id: ref response_id,
                ..
            } => {
                if response_id != id {
                    return Err("worker response ID mismatch".into());
                }
                allowed()?;
                if deadline.is_some_and(|deadline|Instant::now()>=deadline){return Err("worker response deadline exceeded".into());}
                return Ok(message);
            }
            event => on_event(event)?,
        }
    }
}

impl Drop for WorkerProcess {
    fn drop(&mut self) {
        self.stop();
    }
}


