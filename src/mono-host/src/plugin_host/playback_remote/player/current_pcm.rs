//! Decode a bounded window of the currently admitted audio without seeking the player
//! or asking the network for any bytes. Online input is a read-only range snapshot.
use super::{files, PlayerState};
use crate::{models::plugin_host::{ErrorCode, HostError, Result}, plugin_host::{
    playback_remote::audio::AudioWorkerState,
    storage_files::{LocalFile, TaskFiles},
    remote::native::CallContext,
}, workers::protocol::{WorkerMessage, WorkerRequest}};
use rodio::{Decoder, Source, source::UniformSourceIterator};
use serde::Deserialize;
use serde_json::{Value,json};
use sha2::{Digest,Sha256};
use std::{io::{self,Read,Seek,SeekFrom}, path::{Path,PathBuf}, panic::{catch_unwind,AssertUnwindSafe}, sync::{Arc,atomic::{AtomicBool,Ordering}},time::{Duration,SystemTime}};
use crate::context::HostContext as AppHandle;

const RATE: u32=44_100;
const CHANNELS: usize=2;
const MAX_SECONDS: f64=10.;
const MAX_PENDING: usize=16;

#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
struct CacheSnapshot {
    available: bool,
    #[serde(default)] path: Option<PathBuf>,
    #[serde(default)] ranges: Vec<(u64,u64)>,
    #[serde(default)] length: Option<u64>,
    #[serde(default)] completed: bool,
}

/// A decoder can only observe bytes committed before the snapshot. Holes do
/// not behave like EOF or zero samples, and reads never request an HTTP range.
struct CachedOnlyReader<R> { reader: R, position: u64, ranges: Vec<(u64,u64)>, length: Option<u64>, missing: Arc<AtomicBool> }
impl<R:Read+Seek> Read for CachedOnlyReader<R> {
    fn read(&mut self,out:&mut [u8])->io::Result<usize>{
        if out.is_empty(){return Ok(0);}
        if self.length.is_some_and(|length|self.position>=length){return Ok(0);}
        let Some(end)=self.ranges.iter().find_map(|(start,end)|(*start<=self.position&&self.position<*end).then_some(*end)) else {
            self.missing.store(true,Ordering::Release);return Err(io::Error::new(io::ErrorKind::WouldBlock,"PCM source range has not been cached"));
        };
        let available=end-self.position;
        let count=out.len().min(available as usize);
        self.reader.seek(SeekFrom::Start(self.position))?;
        let got=self.reader.read(&mut out[..count])?;
        if got==0{self.missing.store(true,Ordering::Release);return Err(io::Error::new(io::ErrorKind::WouldBlock,"PCM source range no longer available"));}
        self.position+=got as u64;Ok(got)
    }
}
impl<R:Read+Seek> Seek for CachedOnlyReader<R> {
    fn seek(&mut self,pos:SeekFrom)->io::Result<u64>{
        let next=match pos {
            SeekFrom::Start(offset)=>offset as i128,
            SeekFrom::Current(offset)=>self.position as i128+offset as i128,
            SeekFrom::End(offset)=>{
                let Some(length)=self.length else {self.missing.store(true,Ordering::Release);return Err(io::Error::new(io::ErrorKind::WouldBlock,"Audio length not known"));};
                length as i128+offset as i128
            },
        };
        self.position=u64::try_from(next).map_err(|_|io::ErrorKind::InvalidInput)?;Ok(self.position)
    }
}

struct Window{bytes:Vec<u8>,frames:usize}
fn decode_window<R:Read+Seek+Send+Sync+'static>(reader:R,length:Option<u64>,start:u64,frames:usize)->std::result::Result<Window,String>{
    catch_unwind(AssertUnwindSafe(||{
        let mut builder=Decoder::builder().with_data(reader);
        if let Some(length)=length{builder=builder.with_byte_len(length);}
        let mut decoder=builder.build().map_err(|error|error.to_string())?;
        if start>0{decoder.try_seek(Duration::from_secs_f64(start as f64/f64::from(RATE))).map_err(|error|error.to_string())?;}
        let uniform=UniformSourceIterator::new(decoder,CHANNELS as u16,RATE);
        let mut bytes=Vec::with_capacity(frames*CHANNELS*4);
        for value in uniform.take(frames*CHANNELS){
            if !value.is_finite(){return Err("Invalid decoded PCM sample".into());}
            bytes.extend_from_slice(&value.to_le_bytes());
        }
        if bytes.len()%(CHANNELS*4)!=0{return Err("Incomplete decoded PCM frame".into());}
        let frames=bytes.len()/(CHANNELS*4);Ok(Window{bytes,frames})
    })).map_err(|_|"PCM decoder failed".to_string())?
}

fn unavailable(error:impl ToString)->HostError{HostError::new(ErrorCode::ServiceUnavailable,error.to_string())}
fn status(status:&str,generation:Option<u64>)->Value{json!({"status":status,"generation":generation})}
fn current(app:&AppHandle,expected:&str,generation:Option<u64>)->Result<std::result::Result<(String,u64),Value>>{
    let player=app.state::<PlayerState>();let backend=player.inner.lock().map_err(unavailable)?;
    let id=backend.playback_generation;
    if backend.current_source.as_deref()!=Some(expected)||generation.is_some_and(|g|g!=id){return Ok(Err(status("stale",Some(id))));}
    if backend.session_source.as_deref()!=Some(expected)||!backend.session_initialized||player.playback_status.load(Ordering::Acquire)==0{return Ok(Err(status("notLoaded",Some(id))));}
    Ok(Ok((expected.to_owned(),id)))
}
fn cached_snapshot(app:&AppHandle,source:&str)->Result<CacheSnapshot>{
    let request=WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:"audio.currentPcmCache".into(),payload:json!({"expectedSource":source})};
    match app.state::<AudioWorkerState>().request(&request).map_err(unavailable)?{
        WorkerMessage::Response{ok:true,payload:Some(value),..}=>serde_json::from_value(value).map_err(unavailable),
        WorkerMessage::Response{error:Some(error),..}=>Err(unavailable(error)),
        _=>Err(unavailable("Current audio cache is unavailable")),
    }
}

fn output_root(app:&AppHandle,context:&CallContext<'_>)->Result<PathBuf>{
    Ok(crate::paths::plugin_data(app.paths(),&context.access.consumer_binding.plugin_id).map_err(unavailable)?.join("pcm-windows"))
}

pub fn read(app:&AppHandle,params:&Value,context:&CallContext<'_>)->Result<Value>{
    context.check()?;
    let expected=params["expectedSource"].as_str().ok_or_else(||HostError::invalid("Missing current audio guard"))?;
    let generation=params["generation"].as_u64();
    let start=params["startSeconds"].as_f64().filter(|v|v.is_finite()&&*v>=0.&&*v<=4_000_000.).ok_or_else(||HostError::invalid("Invalid PCM start time"))?;
    let duration=params["durationSeconds"].as_f64().filter(|v|v.is_finite()&&*v>0.&&*v<=MAX_SECONDS).ok_or_else(||HostError::invalid("PCM windows are limited to 10 seconds"))?;
    let start_frame=(start*f64::from(RATE)).round() as u64;
    let frames=(duration*f64::from(RATE)).round().max(1.) as usize;
    let (source,id)=match current(app,expected,generation)?{Ok(v)=>v,Err(v)=>return Ok(v)};
    if !super::player_snapshot(app).is_ok_and(|snapshot|snapshot.current_path.as_deref()==Some(source.as_str())){
        return Ok(status("notLoaded",Some(id)));
    }
    let window=if Path::new(&source).is_absolute(){
        // Reuse only the current transport's already-authorized local media.
        let reader=files::open(app,&source).map_err(unavailable)?;
        let length=reader.len().map_err(unavailable)?;
        decode_window(reader,Some(length),start_frame,frames).map_err(unavailable)?
    }else if source.starts_with("http://")||source.starts_with("https://"){
        let snapshot=match cached_snapshot(app,&source){Ok(v)=>v,Err(_)=>return Ok(status("notLoaded",Some(id)))};
        if !snapshot.available||snapshot.ranges.is_empty(){return Ok(status("buffering",Some(id)));}
        let path=snapshot.path.ok_or_else(||unavailable("Current playback cache path missing"))?;
        let _lease=match crate::plugin_host::cache_host_service::files::read_lease(&path){Ok(v)=>v,Err(_)=>return Ok(status("buffering",Some(id)))};
        let file=match LocalFile::read(&path){Ok(v)=>v,Err(_)=>return Ok(status("buffering",Some(id)))};
        let length=snapshot.length.or_else(||snapshot.completed.then(||snapshot.ranges.iter().map(|(_,end)|*end).max()).flatten());
        let missing=Arc::new(AtomicBool::new(false));
        let reader=CachedOnlyReader{reader:file,position:0,ranges:snapshot.ranges,length,missing:missing.clone()};
        let result=decode_window(reader,length,start_frame,frames);
        // Never treat absent compressed bytes as silence, EOF, or model input.
        if missing.load(Ordering::Acquire){return Ok(status("buffering",Some(id)));}
        match result {
            Ok(window) if snapshot.completed||window.frames==frames=>window,
            Ok(_)=>return Ok(status("buffering",Some(id))),
            Err(_) if !snapshot.completed=>return Ok(status("buffering",Some(id))),
            Err(error)=>return Err(unavailable(error)),
        }
    }else{return Ok(status("notLoaded",Some(id)));};
    // Source/generation is checked again before and after publishing a file.
    if let Err(v)=current(app,expected,Some(id))?{return Ok(v);}
    context.check()?;
    let source_key=format!("{:x}",Sha256::digest(format!("{id}\0{source}").as_bytes()));
    if window.frames==0{return Ok(json!({"status":"eof","generation":id,"sourceKey":source_key,"startFrame":start_frame,"frames":0,"eof":true}));}
    let scope=TaskFiles::new(output_root(app,context)?).map_err(unavailable)?;
    let mut pending=0;
    for file in scope.list_files().map_err(unavailable)?{
        if file.extension().and_then(|s|s.to_str())!=Some("f32")||!file.file_stem().and_then(|s|s.to_str()).is_some_and(|s|uuid::Uuid::parse_str(s).is_ok()){continue;}
        if scope.metadata(&file).ok().and_then(|m|m.modified().ok()).and_then(|modified|SystemTime::now().duration_since(modified).ok()).is_some_and(|age|age>Duration::from_secs(15*60)){
            let _=scope.remove(&file);
        }else{pending+=1;}
    }
    if pending>=MAX_PENDING{return Err(unavailable("PCM window capacity reached; consume previous windows first"));}
    let file=scope.save(&uuid::Uuid::new_v4().to_string(),"f32",&window.bytes).map_err(unavailable)?;
    match current(app,expected,Some(id))?{Ok(_)=>{},Err(v)=>{let _=scope.remove(&file);return Ok(v);}}
    if let Err(error)=context.check(){let _=scope.remove(&file);return Err(error);}
    Ok(json!({"status":"ready","generation":id,"sourceKey":source_key,"startFrame":start_frame,"frames":window.frames,
        "path":file,"sampleRate":RATE,"channels":CHANNELS,"sampleFormat":"f32le","eof":window.frames<frames}))
}

#[cfg(test)]
mod tests{
 use super::*;
 use std::io::Cursor;
 fn wave(frames:usize)->Vec<u8>{
    let mut bytes=Vec::new();let size=(frames*4) as u32;
    bytes.extend(b"RIFF");bytes.extend((36+size).to_le_bytes());bytes.extend(b"WAVEfmt ");bytes.extend(16u32.to_le_bytes());bytes.extend(1u16.to_le_bytes());bytes.extend(2u16.to_le_bytes());bytes.extend(RATE.to_le_bytes());bytes.extend((RATE*4).to_le_bytes());bytes.extend(4u16.to_le_bytes());bytes.extend(16u16.to_le_bytes());bytes.extend(b"data");bytes.extend(size.to_le_bytes());
    for i in 0..frames{let sample=(i%1000) as i16;bytes.extend(sample.to_le_bytes());bytes.extend((-sample).to_le_bytes());}bytes
 }
 #[test] fn cached_ranges_do_not_read_holes_or_invent_data(){
    let flag=Arc::new(AtomicBool::new(false));let mut reader=CachedOnlyReader{reader:Cursor::new(vec![1,2,3,4,5,6]),position:0,ranges:vec![(0,2),(4,6)],length:Some(6),missing:flag.clone()};
    let mut buffer=[0;4];assert_eq!(reader.read(&mut buffer).unwrap(),2);assert_eq!(&buffer[..2],&[1,2]);assert_eq!(reader.read(&mut buffer).unwrap_err().kind(),io::ErrorKind::WouldBlock);assert!(flag.load(Ordering::Acquire));
    reader.seek(SeekFrom::Start(4)).unwrap();assert_eq!(reader.read(&mut buffer).unwrap(),2);assert_eq!(&buffer[..2],&[5,6]);assert_eq!(reader.read(&mut buffer).unwrap(),0);
 }
 #[test] fn compressed_cached_prefix_decodes_before_file_is_complete(){
    // Optional local synthetic fixtures; no network or library song is used.
    for var in ["MONO_PCM_FIXTURE_MP3","MONO_PCM_FIXTURE_FLAC"]{
        let Ok(path)=std::env::var(var) else{continue};
        let file=std::fs::read(path).unwrap();let length=file.len() as u64;let prefix=length*3/4;
        for position in [0,4*RATE as u64]{
            let flag=Arc::new(AtomicBool::new(false));let reader=CachedOnlyReader{reader:Cursor::new(file.clone()),position:0,ranges:vec![(0,prefix)],length:Some(length),missing:flag.clone()};
            let result=decode_window(reader,Some(length),position,7*RATE as usize);
            assert!(result.as_ref().is_ok_and(|w|w.frames==7*RATE as usize)&&!flag.load(Ordering::Acquire),"{var} seek={position}: frames={:?}, missing={}",result.as_ref().map(|w|w.frames),flag.load(Ordering::Acquire));
        }
    }
 }
 #[test] fn existing_pcm_decode_has_exact_requested_source_window(){
    let bytes=wave(44100*2);let size=bytes.len() as u64;
    let window=decode_window(Cursor::new(bytes.clone()),Some(size),44100,100).unwrap();assert_eq!(window.frames,100);assert_eq!(window.bytes.len(),800);
    let left=f32::from_le_bytes(window.bytes[0..4].try_into().unwrap());assert!((left-(100f32/32768.)).abs()<0.0001,"unexpected source position {left}");
    let ready_flag=Arc::new(AtomicBool::new(false));let ready=CachedOnlyReader{reader:Cursor::new(bytes.clone()),position:0,ranges:vec![(0,80_000)],length:Some(size),missing:ready_flag.clone()};
    let prefix_window=decode_window(ready,Some(size),0,100).unwrap();assert_eq!(prefix_window.frames,100);assert!(!ready_flag.load(Ordering::Acquire),"already-cached prefix must be usable before full file completion");
    let flag=Arc::new(AtomicBool::new(false));let reader=CachedOnlyReader{reader:Cursor::new(bytes),position:0,ranges:vec![(0,80_000)],length:Some(size),missing:flag.clone()};
    let _=decode_window(reader,Some(size),44100,100);assert!(flag.load(Ordering::Acquire),"uncached source window must not silently read future bytes");
 }
}
