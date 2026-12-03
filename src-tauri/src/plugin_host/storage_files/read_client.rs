use super::read_transport::{Request, READ_BLOCK_SIZE};
use std::{io::{self, BufReader, Read, Seek, SeekFrom, Write}, net::{SocketAddr, TcpStream}, time::Duration};

/// Worker-side reader: owns a session credential, never a disk path.
pub(crate) struct SessionReader{address:SocketAddr,token:String,session:String,size:u64,offset:u64,cache:Vec<u8>,cache_start:u64,connection:Option<BufReader<TcpStream>>}
#[derive(serde::Serialize,serde::Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct ReadDescriptor{pub address:SocketAddr,pub token:String,pub session:String,pub size:u64}
impl SessionReader{pub(crate) fn new(address:SocketAddr,token:String,session:String,size:u64)->io::Result<Self>{if !address.ip().is_loopback() || uuid::Uuid::parse_str(&token).is_err() || uuid::Uuid::parse_str(&session).is_err(){return Err(io::ErrorKind::InvalidInput.into());}Ok(Self{address,token,session,size,offset:0,cache:Vec::new(),cache_start:0,connection:None})}}
impl Read for SessionReader {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        
        if buffer.is_empty() || self.offset>=self.size{return Ok(0);}
        if self.offset>=self.cache_start {
            let index=self.offset-self.cache_start;
            if index<(self.cache.len() as u64) {
                let index=index as usize;
                let count=buffer.len().min(self.cache.len()-index);
                buffer[..count].copy_from_slice(&self.cache[index..index+count]);
                self.offset+=count as u64;
                return Ok(count);
            }
        }
        // Fetch a full protocol block even when the decoder requests a few bytes.
        let length=(self.size-self.offset).min(READ_BLOCK_SIZE as u64) as usize;
        let mut frame=serde_json::to_vec(&Request{token:self.token.clone(),session:self.session.clone(),offset:self.offset,length,close:false}).map_err(|_|io::ErrorKind::InvalidData)?;
        frame.push(b'\n');
        let mut data=Vec::new();
        for attempt in 0..2 {
            if self.connection.is_none() {
                let stream=TcpStream::connect_timeout(&self.address,Duration::from_secs(2))?;
                stream.set_nodelay(true)?;
                stream.set_read_timeout(Some(Duration::from_secs(2)))?;
                stream.set_write_timeout(Some(Duration::from_secs(2)))?;
                self.connection=Some(BufReader::new(stream));
            }
            data.clear();
            let connection=self.connection.as_mut().unwrap();
            let result=(|| -> io::Result<()> {
                connection.get_mut().write_all(&frame)?;
                let mut header=[0u8;4];connection.read_exact(&mut header)?;
                let count=u32::from_le_bytes(header);
                if count==u32::MAX{return Err(io::ErrorKind::PermissionDenied.into());}
                if count as usize>length{return Err(io::ErrorKind::InvalidData.into());}
                data.resize(count as usize,0);connection.read_exact(&mut data)?;
                Ok(())
            })();
            match result {
                Ok(())=>break,
                Err(error)=>{
                    self.connection=None;
                    if attempt==1 || matches!(error.kind(),io::ErrorKind::PermissionDenied|io::ErrorKind::InvalidData) {return Err(error);}
                }
            }
        }
        if data.len()>length || self.offset.checked_add(data.len() as u64).is_none_or(|end|end>self.size){return Err(io::ErrorKind::InvalidData.into());}
        self.cache_start=self.offset;
        self.cache=data;
        let count=buffer.len().min(self.cache.len());
        buffer[..count].copy_from_slice(&self.cache[..count]);
        self.offset+=count as u64;
        Ok(count)
    }
}
impl Seek for SessionReader {
    fn seek(&mut self, position: SeekFrom) -> io::Result<u64> {
        
        let next=match position {SeekFrom::Start(offset)=>i128::from(offset),SeekFrom::Current(offset)=>i128::from(self.offset)+i128::from(offset),SeekFrom::End(offset)=>i128::from(self.size)+i128::from(offset)};
        if next<0 || next>i128::from(self.size){return Err(io::ErrorKind::InvalidInput.into());}
        self.offset=next as u64;Ok(self.offset)
    }
}
