//! Bearer URLs for already authorized file readers, never arbitrary filesystem paths.
use super::Reader;
use crate::plugin_host::{gateway::Binding, remote::access::Access};
use std::{collections::BTreeMap, io::{self, BufRead, BufReader, Read, Seek, SeekFrom, Write}, net::{TcpListener, TcpStream}, sync::{Arc, Mutex, atomic::{AtomicBool, AtomicUsize, Ordering}}, time::{Duration, Instant}};

struct Entry { reader: Reader, access: Access, size: u64, mime: &'static str, expires: Option<Instant> }
pub(crate) struct Resources { entries: Arc<Mutex<BTreeMap<String, Entry>>>, address: std::net::SocketAddr, stop: Arc<AtomicBool> }
impl Resources {
    pub(crate) fn start() -> io::Result<Self> {
        let listener=TcpListener::bind("127.0.0.1:0")?; listener.set_nonblocking(true)?;
        let address=listener.local_addr()?; let entries=Arc::new(Mutex::new(BTreeMap::<String,Entry>::new()));
        let stop=Arc::new(AtomicBool::new(false)); let stopping=stop.clone();let pool=entries.clone();
        std::thread::Builder::new().name("mono-file-resources".into()).spawn(move||{
            let active=Arc::new(AtomicUsize::new(0));
            let mut swept=Instant::now();
            while !stopping.load(Ordering::Acquire) {
                // Leave pending connections in the listener queue instead of resetting
                // browser image requests when all eight readers are temporarily busy.
                if active.load(Ordering::Acquire)>=8 {std::thread::sleep(Duration::from_millis(10));continue;}
                match listener.accept() {
                    Ok((stream,_))=>{
                        active.fetch_add(1,Ordering::AcqRel);
                        let pool=pool.clone();let stop=stopping.clone();let count=active.clone();
                        if std::thread::Builder::new().name("mono-file-resource-read".into()).spawn(move||{let _=serve(stream,address,&pool,&stop);count.fetch_sub(1,Ordering::AcqRel);}).is_err(){active.fetch_sub(1,Ordering::AcqRel);}
                    },
                    Err(error) if error.kind()==io::ErrorKind::WouldBlock=>std::thread::sleep(Duration::from_millis(10)),
                    Err(_)=>break,
                }
                if swept.elapsed()>=Duration::from_secs(1){if let Ok(mut entries)=pool.lock(){entries.retain(|_,entry|valid(entry));}swept=Instant::now();}
            }
            if let Ok(mut entries)=pool.lock(){entries.clear();}
        })?;
        Ok(Self{entries,address,stop})
    }
    pub(crate) fn open(&self,reader:Reader,access:Access)->io::Result<serde_json::Value>{self.open_kind(reader,access,false,false,false)}
    pub(crate) fn open_image(&self,reader:Reader,access:Access,loopback:bool)->io::Result<serde_json::Value>{self.open_kind(reader,access,true,loopback,false)}
    // Only the compiled transcode service can register its already encoded
    // MP3 output; arbitrary file MIME handling remains unchanged.
    pub(crate) fn open_encoded_mp3(&self,reader:Reader,access:Access)->io::Result<serde_json::Value>{self.open_kind(reader,access,false,true,true)}
    fn open_kind(&self,mut reader:Reader,access:Access,image_only:bool,loopback:bool,encoded_mp3:bool)->io::Result<serde_json::Value>{
        access.check().map_err(|_|io::ErrorKind::PermissionDenied)?;
        let size=reader.len()?;let mut header=[0;32];let read=reader.read(&mut header)?;reader.seek(SeekFrom::Start(0))?;
        let mime=if encoded_mp3 {
            if read<4 || header[0]!=0xff || (header[1]&0xe6)!=0xe2{return Err(io::ErrorKind::InvalidData.into());} "audio/mpeg"
        }else{mime(&header[..read]).ok_or(io::ErrorKind::InvalidData)?};
        if image_only && !mime.starts_with("image/"){return Err(io::ErrorKind::InvalidData.into());}
        let mut entries=self.entries.lock().map_err(|_|io::ErrorKind::Other)?;entries.retain(|_,entry|valid(entry));
        if entries.len()>=128 || entries.values().filter(|entry|same(&entry.access.consumer_binding,&access.consumer_binding)).count()>=64{return Err(io::ErrorKind::OutOfMemory.into());}
        let id=uuid::Uuid::new_v4().to_string();
        let use_loopback=loopback || !mime.starts_with("image/");
        let url=if use_loopback{format!("http://{}/{id}",self.address)}else{image_url(&id)};
        entries.insert(id.clone(),Entry{reader,access,size,mime,expires:use_loopback.then(||Instant::now()+Duration::from_secs(1800))});
        Ok(serde_json::json!({"id":id,"url":url}))
    }
    pub(crate) fn close(&self,id:&str,binding:&Binding)->bool{
        let Ok(mut entries)=self.entries.lock()else{return false;};
        if entries.get(id).is_some_and(|entry|same(&entry.access.consumer_binding,binding)){entries.remove(id);true}else{false}
    }
    /// Recognize only URLs issued by this live registry, never arbitrary loopback services.
    pub(crate) fn owns_url(&self,source:&str)->bool {
        self.loopback_resource(source, None).is_some()
    }
    pub(crate) fn loopback_resource(&self, source: &str, binding: Option<&Binding>) -> Option<String> {
        let url = tauri::Url::parse(source).ok()?;
        if url.scheme() != "http" || url.host_str() != Some("127.0.0.1")
            || url.port() != Some(self.address.port()) || !url.username().is_empty()
            || url.password().is_some() || url.query().is_some() || url.fragment().is_some()
        {
            return None;
        }
        let id = url.path().trim_start_matches('/');
        let entries = self.entries.lock().ok()?;
        let entry = entries.get(id)?;
        (entry.expires.is_some() && valid(entry)
            && binding.is_none_or(|binding| same(&entry.access.consumer_binding, binding)))
            .then(|| id.to_owned())
    }
    pub(crate) fn image(&self,id:&str)->io::Result<(&'static str,Vec<u8>)>{
        let mut entries=self.entries.lock().map_err(|_|io::ErrorKind::Other)?;
        let entry=entries.get_mut(id).filter(|entry|valid(entry) && entry.expires.is_none() && entry.mime.starts_with("image/")).ok_or(io::ErrorKind::NotFound)?;
        if entry.size>32*1024*1024{return Err(io::ErrorKind::InvalidData.into());}
        entry.reader.seek(SeekFrom::Start(0))?;
        let mut bytes=Vec::with_capacity(entry.size as usize);
        (&mut entry.reader).take(entry.size+1).read_to_end(&mut bytes)?;
        if bytes.len() as u64!=entry.size || !valid(entry){return Err(io::ErrorKind::InvalidData.into());}
        Ok((entry.mime,bytes))
    }
    
}
impl Drop for Resources {fn drop(&mut self){self.stop.store(true,Ordering::Release);}}



fn image_url(id:&str)->String{
    #[cfg(any(target_os="windows",target_os="android"))]
    let prefix="http://mono-image.localhost/resource";
    #[cfg(not(any(target_os="windows",target_os="android")))]
    let prefix="mono-image://localhost/resource";
    format!("{prefix}/{id}")
}
fn same(a:&Binding,b:&Binding)->bool{a.plugin_id==b.plugin_id && a.instance_id==b.instance_id && a.revision==b.revision}
fn valid(entry:&Entry)->bool{entry.expires.map_or(true,|expires|Instant::now()<expires) && entry.access.check().is_ok() && entry.reader.len().is_ok_and(|size|size==entry.size)}
fn mime(header:&[u8])->Option<&'static str>{
    if header.starts_with(b"\x89PNG\r\n\x1a\n"){Some("image/png")}
    else if header.starts_with(b"\xff\xd8\xff"){Some("image/jpeg")}
    else if header.starts_with(b"GIF87a") || header.starts_with(b"GIF89a"){Some("image/gif")}
    else if header.starts_with(b"BM"){Some("image/bmp")}
    else if header.starts_with(b"RIFF") && header.get(8..12)==Some(b"WEBP"){Some("image/webp")}
    else if header.get(4..8)==Some(b"ftyp"){Some("video/mp4")}
    else if header.starts_with(b"\x1a\x45\xdf\xa3"){Some("video/webm")}else{None}
}
pub(crate) fn range(value:Option<&str>,size:u64)->Option<(u64,u64)>{
    if size==0{return None;}let Some(value)=value else{return Some((0,size-1));};
    let (start,end)=value.strip_prefix("bytes=")?.split_once('-')?;
    if start.is_empty(){let suffix=end.parse::<u64>().ok()?;if suffix==0{return None;}return Some((size.saturating_sub(suffix),size-1));}
    let start=start.parse::<u64>().ok()?;let end=if end.is_empty(){size-1}else{end.parse::<u64>().ok()?.min(size-1)};
    (start<=end && start<size).then_some((start,end))
}
fn failure(stream:&mut TcpStream,status:&str,extra:&str)->io::Result<()>{write!(stream,"HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\nCache-Control: no-store\r\n{extra}\r\n")}
fn serve(mut stream:TcpStream,address:std::net::SocketAddr,pool:&Mutex<BTreeMap<String,Entry>>,stop:&AtomicBool)->io::Result<()>{
    stream.set_read_timeout(Some(Duration::from_millis(200)))?;stream.set_write_timeout(Some(Duration::from_secs(1)))?;
    let mut input=BufReader::new(stream.try_clone()?);let mut bytes=Vec::new();let deadline=Instant::now()+Duration::from_secs(2);
    loop{
        if stop.load(Ordering::Acquire) || Instant::now()>=deadline{return Ok(());}
        let available=match input.fill_buf(){Ok(bytes)=>bytes,Err(error) if matches!(error.kind(),io::ErrorKind::TimedOut|io::ErrorKind::WouldBlock)=>continue,Err(error)=>return Err(error)};
        if available.is_empty(){return Ok(());}let count=available.len().min(8193-bytes.len());bytes.extend_from_slice(&available[..count]);input.consume(count);
        if bytes.len()>8192{return failure(&mut stream,"431 Request Header Fields Too Large","");}
        if bytes.windows(4).any(|bytes|bytes==b"\r\n\r\n"){break;}
    }
    let Ok(text)=std::str::from_utf8(&bytes)else{return failure(&mut stream,"400 Bad Request","");};
    let mut lines=text.split("\r\n");let parts:Vec<_>=lines.next().unwrap_or("").split(' ').collect();
    if parts.len()!=3 || !matches!(parts[0],"GET"|"HEAD") || parts[2]!="HTTP/1.1"{return failure(&mut stream,"405 Method Not Allowed","");}
    let Some(id)=parts[1].strip_prefix('/')else{return failure(&mut stream,"404 Not Found","");};
    if uuid::Uuid::parse_str(id).is_err(){return failure(&mut stream,"404 Not Found","");}
    let mut host=None;let mut requested=None;
    for line in lines.take_while(|line|!line.is_empty()){
        let Some((name,value))=line.split_once(':')else{return failure(&mut stream,"400 Bad Request","");};
        if name.eq_ignore_ascii_case("host"){if host.replace(value.trim()).is_some(){return failure(&mut stream,"400 Bad Request","");}}
        if name.eq_ignore_ascii_case("range"){if requested.replace(value.trim()).is_some(){return failure(&mut stream,"400 Bad Request","");}}
    }
    if host!=Some(address.to_string().as_str()){return failure(&mut stream,"403 Forbidden","");}
    let (size,mime)= {
        let mut entries=pool.lock().map_err(|_|io::ErrorKind::Other)?;
        let Some(entry)=entries.get_mut(id).filter(|entry|valid(entry) && entry.expires.is_some())else{return failure(&mut stream,"404 Not Found","");};
        if entry.expires.is_some(){entry.expires=Some(Instant::now()+Duration::from_secs(1800));}(entry.size,entry.mime)
    };
    let Some((start,end))=range(requested,size)else{return failure(&mut stream,"416 Range Not Satisfiable",&format!("Content-Range: bytes */{size}\r\n"));};
    let partial=if requested.is_some(){format!("Content-Range: bytes {start}-{end}/{size}\r\n")}else{String::new()};
    write!(stream,"HTTP/1.1 {}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\n{partial}Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",if requested.is_some(){"206 Partial Content"}else{"200 OK"},end-start+1)?;
    if parts[0]=="HEAD"{return Ok(());}
    let mut offset=start;let mut buffer=[0;32768];
    while offset<=end && !stop.load(Ordering::Acquire){
        let read={
            let mut entries=pool.lock().map_err(|_|io::ErrorKind::Other)?;
            let entry=entries.get_mut(id).filter(|entry|valid(entry)).ok_or(io::ErrorKind::PermissionDenied)?;
            if entry.expires.is_some(){entry.expires=Some(Instant::now()+Duration::from_secs(1800));}entry.reader.seek(SeekFrom::Start(offset))?;
            let count=((end-offset+1).min(buffer.len() as u64))as usize;entry.reader.read(&mut buffer[..count])?
        };
        if read==0{return Err(io::ErrorKind::UnexpectedEof.into());}stream.write_all(&buffer[..read])?;offset+=read as u64;
    }
    Ok(())
}


