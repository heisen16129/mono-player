//! CLI IPC client: discovery, connection, request framing and response delivery.
use crate::location::{self, Result};
use mono_ipc_protocol::{pipe, Request, Response, API_VERSION};
pub(crate) use mono_ipc_protocol::pipe::user_sid;
use serde_json::{json, Value};
use std::{io, time::Duration};
use tokio::io::AsyncWriteExt;

pub(crate) struct RemoteClient<'a> { pub address: &'a str }
impl RemoteClient<'_> {
    pub fn call(&self, service: &str, method: &str, params: Value) -> Result<Value> {
        self.request("services.call", json!({"serviceId":service,"method":method,"params":params}))
    }
    pub fn control(&self, method: &str, params: Value) -> Result<Value> {
        self.request(method, params)
    }
    fn request(&self, method: &str, params: Value) -> Result<Value> {
        tokio::runtime::Builder::new_current_thread().enable_all().build()?.block_on(async {
            let mut stream = pipe::client::connect(self.address).await?;
            let request = Request {api_version:API_VERSION,request_id:uuid::Uuid::new_v4().to_string(),method:method.into(),params};
            let response = tokio::time::timeout(Duration::from_secs(125), async {
                pipe::write(&mut stream,&request).await?;
                let response:Response=pipe::read(&mut stream).await?;
                stream.write_u8(1).await?;
                Ok::<_,io::Error>(response)
            }).await??;
            if response.request_id != request.request_id { return Err("Mismatched Mono Remote response".into()); }
            response.result.map_err(Into::into)
        })
    }
}

pub(crate) fn address(sid: &str) -> Result<(location::Location, String)> {
    let location = location::locate()?;
    let address = pipe::address(sid, location.portable.then_some(location.root.as_path()));
    Ok((location, address))
}
fn runtime() -> io::Result<tokio::runtime::Runtime> {
    tokio::runtime::Builder::new_current_thread().enable_all().build()
}

pub(crate) fn unavailable(error: &(dyn std::error::Error + 'static)) -> bool {
    error.downcast_ref::<io::Error>().is_some_and(|error|
        error.kind() == io::ErrorKind::NotFound || pipe::disconnected(error))
}

pub(crate) fn pipe_exists(address: &str) -> Result<bool> {
    match runtime()?.block_on(pipe::client::connect(address)) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound || pipe::disconnected(&error) => Ok(false),
        Err(error) if error.kind() == io::ErrorKind::TimedOut => Ok(true),
        Err(error) => Err(error.into()),
    }
}

