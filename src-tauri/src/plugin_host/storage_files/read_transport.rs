use super::ReadSessions;

pub(super) const READ_BLOCK_SIZE: usize = 1024 * 1024;
use serde::{Deserialize, Serialize};
use std::{io::{self, BufReader, Read, Write}, net::{TcpListener, TcpStream}, sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}}, time::Duration};

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Request { pub token: String, pub session: String, pub offset: u64, pub length: usize, pub close: bool }
// Responses are a u32 little-endian length followed by raw bytes; u32::MAX means rejected.

/// One host-issued worker connection; never published as a general gateway endpoint.
pub(crate) struct ReadTransport {
    pub address: std::net::SocketAddr,
    pub token: String,
    stop: Arc<AtomicBool>,
    closed: Arc<AtomicBool>,
}
impl ReadTransport {
    pub(crate) fn start(worker: String, sessions: Arc<Mutex<ReadSessions>>) -> io::Result<Self> {
        let listener=TcpListener::bind("127.0.0.1:0")?;
        listener.set_nonblocking(true)?;
        let address=listener.local_addr()?;
        let token=uuid::Uuid::new_v4().to_string();let credential=token.clone();
        let stop=Arc::new(AtomicBool::new(false));let stopping=stop.clone();
        let closed=Arc::new(AtomicBool::new(false));let completion=closed.clone();
        std::thread::Builder::new().name("mono-file-reader".into()).spawn(move||{
            while !stopping.load(Ordering::Acquire) {
                match listener.accept() {
                    Ok((stream,_))=>{let _=serve(stream,&credential,&worker,&sessions,&stopping);},
                    Err(error) if error.kind()==io::ErrorKind::WouldBlock=>std::thread::sleep(Duration::from_millis(10)),
                    Err(_)=>break,
                }
            }
            drop(listener);
            if let Ok(mut sessions)=sessions.lock(){sessions.close_worker(&worker);completion.store(true,Ordering::Release);}
        })?;
        Ok(Self{address,token,stop,closed})
    }
    /// Success means the listener is closed and this worker's file sessions are released.
    pub(crate) fn shutdown(&self, timeout: Duration) -> bool {
        self.stop.store(true,Ordering::Release);
        let deadline=std::time::Instant::now()+timeout.min(Duration::from_secs(3));
        while !self.closed.load(Ordering::Acquire) {
            if std::time::Instant::now()>=deadline{return false;}
            std::thread::sleep(Duration::from_millis(5).min(deadline.saturating_duration_since(std::time::Instant::now())));
        }
        true
    }
}
impl Drop for ReadTransport { fn drop(&mut self){self.stop.store(true,Ordering::Release);} }
fn serve(stream: TcpStream, token: &str, worker: &str, sessions: &Mutex<ReadSessions>, stop: &AtomicBool) -> io::Result<()> {
    stream.set_nodelay(true)?;
    stream.set_read_timeout(Some(Duration::from_millis(100)))?;
    stream.set_write_timeout(Some(Duration::from_secs(1)))?;
    let mut input=BufReader::new(stream.try_clone()?);let mut output=stream;
    loop {
        if stop.load(Ordering::Acquire){return Ok(());}
        let mut bytes=Vec::new();
        let deadline=std::time::Instant::now()+Duration::from_secs(1);
        loop{
            if stop.load(Ordering::Acquire){return Ok(());}
            if std::time::Instant::now()>=deadline{return Err(io::ErrorKind::TimedOut.into());}
            let mut byte=[0];
            match input.read(&mut byte){
                Ok(0) if bytes.is_empty()=>return Ok(()),
                Ok(0)=>return Err(io::ErrorKind::InvalidData.into()),
                Ok(_)=>{bytes.push(byte[0]);if byte[0]==b'\n' || bytes.len()>2048{break;}},
                Err(error) if matches!(error.kind(),io::ErrorKind::TimedOut|io::ErrorKind::WouldBlock)=>continue,
                Err(error)=>return Err(error),
            }
        }
        if bytes.len()>2048 || bytes.last()!=Some(&b'\n'){return Err(io::ErrorKind::InvalidData.into());}
        let request:Request=serde_json::from_slice(&bytes).map_err(|_|io::ErrorKind::InvalidData)?;
        if request.token!=token{return Err(io::ErrorKind::PermissionDenied.into());}
        if stop.load(Ordering::Acquire){return Ok(());}
        let mut sessions=sessions.lock().map_err(|_|io::ErrorKind::Other)?;
        let data=if request.close {
            if request.offset!=0 || request.length!=0 { None }
            else { sessions.close(worker,&request.session).then(Vec::new) }
        } else { sessions.read_at(worker,&request.session,request.offset,request.length).ok() };
        drop(sessions);
        let length=data.as_ref().map_or(u32::MAX,|data|data.len() as u32);
        output.write_all(&length.to_le_bytes())?;
        if let Some(data)=data {output.write_all(&data)?;}
        output.flush()?;
    }
}
