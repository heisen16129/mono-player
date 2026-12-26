//! Shared low-level Named Pipe connection, enabled only by native clients.
use std::{io,time::Duration};
use tokio::net::windows::named_pipe::{ClientOptions,NamedPipeClient};

pub async fn connect(name: &str) -> io::Result<NamedPipeClient> {
    for _ in 0..20 {
        match ClientOptions::new().open(name) {
            Ok(client) => return Ok(client),
            Err(error) if error.raw_os_error() == Some(231) => tokio::time::sleep(Duration::from_millis(50)).await,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(io::ErrorKind::TimedOut, "Mono local IPC is busy"))
}

