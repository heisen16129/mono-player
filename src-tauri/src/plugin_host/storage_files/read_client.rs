use super::read_transport::{Request, Response};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{io::{self, BufRead, BufReader, Read, Seek, SeekFrom, Write}, net::{SocketAddr, TcpStream}, time::Duration};

/// Worker-side reader: owns a session credential, never a disk path.
pub(crate) struct SessionReader{address:SocketAddr,token:String,session:String,size:u64,offset:u64}
#[derive(serde::Serialize,serde::Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct ReadDescriptor{pub address:SocketAddr,pub token:String,pub session:String,pub size:u64}
impl SessionReader{pub(crate) fn new(address:SocketAddr,token:String,session:String,size:u64)->io::Result<Self>{if !address.ip().is_loopback() || uuid::Uuid::parse_str(&token).is_err() || uuid::Uuid::parse_str(&session).is_err(){return Err(io::ErrorKind::InvalidInput.into());}Ok(Self{address,token,session,size,offset:0})}}
impl Read for SessionReader {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        
        if buffer.is_empty(){return Ok(0);}
        let length=buffer.len().min(32768);
        let mut stream=TcpStream::connect_timeout(&self.address,Duration::from_secs(2))?;
        stream.set_nodelay(true)?;
        stream.set_read_timeout(Some(Duration::from_secs(2)))?;stream.set_write_timeout(Some(Duration::from_secs(2)))?;
        let mut frame=serde_json::to_vec(&Request{token:self.token.clone(),session:self.session.clone(),offset:self.offset,length,close:false}).map_err(|_|io::ErrorKind::InvalidData)?; frame.push(b'\n'); stream.write_all(&frame)?;
        let mut line=Vec::new();BufReader::new(stream).take(65537).read_until(b'\n',&mut line)?;
        if line.len()>65536 || line.last()!=Some(&b'\n'){return Err(io::ErrorKind::InvalidData.into());}
        let response:Response=serde_json::from_slice(&line).map_err(|_|io::ErrorKind::InvalidData)?;
        let data=STANDARD.decode(response.data.ok_or(io::ErrorKind::PermissionDenied)?).map_err(|_|io::ErrorKind::InvalidData)?;
        if data.len()>length || self.offset.checked_add(data.len() as u64).is_none_or(|end|end>self.size){return Err(io::ErrorKind::InvalidData.into());}
        buffer[..data.len()].copy_from_slice(&data);self.offset+=data.len() as u64;Ok(data.len())
    }
}
impl Seek for SessionReader {
    fn seek(&mut self, position: SeekFrom) -> io::Result<u64> {
        
        let next=match position {SeekFrom::Start(offset)=>i128::from(offset),SeekFrom::Current(offset)=>i128::from(self.offset)+i128::from(offset),SeekFrom::End(offset)=>i128::from(self.size)+i128::from(offset)};
        if next<0 || next>i128::from(self.size){return Err(io::ErrorKind::InvalidInput.into());}
        self.offset=next as u64;Ok(self.offset)
    }
}
