//! Read local files or authorized HTTP audio without a child transcoder.
use super::Audio;
use reqwest::{blocking::{Client, Response}, header, redirect::Policy, Url};
use rodio::{Decoder, Source};
use std::{fs::File, io::{self, BufReader, Read, Seek, SeekFrom}, sync::{Arc,Mutex}, time::Duration};

pub(super) type Alive=Arc<dyn Fn()->bool+Send+Sync>;
pub(super) type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub(super) fn invalid(message: &str) -> io::Error { io::Error::new(io::ErrorKind::InvalidData, message) }
pub(super) fn checked_url(url:&Url, listener_port:u16)->bool {
    matches!(url.scheme(),"http"|"https") && url.host_str().is_some() && url.username().is_empty() && url.password().is_none() && url.port_or_known_default()!=Some(listener_port)
}
pub(super) fn network_client(listener_port:u16)->Result<Client> {
    Ok(Client::builder().no_proxy().connect_timeout(Duration::from_secs(5)).timeout(Duration::from_secs(15)).redirect(Policy::custom(move |attempt| {
        if attempt.previous().len()<10 && checked_url(attempt.url(),listener_port) {attempt.follow()} else {attempt.error("Rejected audio redirect")}
    })).build()?)
}

pub(super) enum Reader {
    File(File),
    Remote(Remote),
    Hls(super::hls::HlsReader),
}
impl Read for Reader {
    fn read(&mut self, buf:&mut [u8])->io::Result<usize> {match self {Self::File(file)=>file.read(buf),Self::Remote(remote)=>remote.read(buf),Self::Hls(hls)=>hls.read(buf)}}
}
impl Seek for Reader {
    fn seek(&mut self, pos:SeekFrom)->io::Result<u64> {match self {Self::File(file)=>file.seek(pos),Self::Remote(remote)=>remote.seek(pos),Self::Hls(hls)=>hls.seek(pos)}}
}
/// Forward-only for live radio; Range is used only when the upstream explicitly
/// reports and honors byte ranges. Response is kept behind a Mutex only to meet
/// Rodio's Sync reader bound. A decoder owns it exclusively.
pub(super) struct Remote {
    client: Client,
    url: Url,
    response: Mutex<Response>,
    pos: u64,
    len: Option<u64>,
    ranges: bool,
    alive: Alive,
}
impl Remote {
    fn open(url:&Url,listener_port:u16,alive:Alive)->Result<(Reader,Option<String>,Option<String>,Option<u64>,bool)> {
        if !checked_url(url,listener_port) {return Err(invalid("Invalid audio URL").into());}
        let client=network_client(listener_port)?;
        let response=client.get(url.clone()).header(header::ACCEPT_ENCODING,"identity").send()?.error_for_status()?;
        let url=response.url().clone();
        let mime=response.headers().get(header::CONTENT_TYPE).and_then(|v|v.to_str().ok()).and_then(|v|v.split(';').next()).map(str::to_owned);
        let hls=url.path().to_ascii_lowercase().ends_with(".m3u8") || mime.as_ref().is_some_and(|m|m.to_ascii_lowercase().contains("mpegurl"));
        if hls {
            let reader=super::hls::HlsReader::new(response,client,listener_port,alive)?;let hint=reader.hint().map(str::to_owned);
            return Ok((Reader::Hls(reader),None,hint,None,false));
        }
        let len=response.content_length();
        let ranges=len.is_some() && response.headers().get(header::ACCEPT_RANGES).and_then(|v|v.to_str().ok()).is_some_and(|value|value.eq_ignore_ascii_case("bytes"));
        let hint=url.path().rsplit('.').next().filter(|text|text.len()<=8).map(str::to_owned);
        Ok((Reader::Remote(Self{client,url,response:Mutex::new(response),pos:0,len,ranges,alive}),mime,hint,len,ranges))
    }
    fn raw_response(&mut self)->io::Result<&mut Response> {self.response.get_mut().map_err(|_|invalid("Audio stream unavailable"))}
}
impl Read for Remote {
    fn read(&mut self,buf:&mut [u8])->io::Result<usize> {
        if !(self.alive)(){return Err(io::Error::new(io::ErrorKind::Interrupted,"Audio request cancelled"));}
        if self.len.is_some_and(|len|self.pos>=len) {return Ok(0);}
        let size=self.raw_response()?.read(buf)?;self.pos=self.pos.saturating_add(size as u64);Ok(size)
    }
}
impl Seek for Remote {
    fn seek(&mut self,pos:SeekFrom)->io::Result<u64> {
        let offset=match pos {
            SeekFrom::Start(value)=>Some(value),
            SeekFrom::Current(value)=>self.pos.checked_add_signed(value),
            SeekFrom::End(value)=>self.len.and_then(|len|len.checked_add_signed(value)),
        }.ok_or_else(||invalid("Invalid audio seek offset"))?;
        if offset==self.pos {return Ok(offset);}
        if !self.ranges || self.len.is_none_or(|len|offset>len) {return Err(io::Error::new(io::ErrorKind::Unsupported,"Upstream is not seekable"));}
        if self.len==Some(offset){self.pos=offset;return Ok(offset);}
        let response=self.client.get(self.url.clone()).header(header::ACCEPT_ENCODING,"identity").header(header::RANGE,format!("bytes={offset}-")).send().map_err(io::Error::other)?;
        let expected=format!("bytes {offset}-");
        if response.status()!=reqwest::StatusCode::PARTIAL_CONTENT || !response.headers().get(header::CONTENT_RANGE).and_then(|v|v.to_str().ok()).is_some_and(|v|v.starts_with(&expected)) {
            return Err(invalid("Upstream rejected audio range"));
        }
        *self.raw_response()?=response;self.pos=offset;Ok(offset)
    }
}

pub(super) fn decode(audio:&Audio,listener_port:u16,alive:Alive)->Result<Box<dyn Source+Send>> {
    let (reader,len,seekable,mime,hint)=match audio {
        Audio::File(path)=>{
            let file=File::open(path)?;let info=file.metadata()?;
            if !info.is_file(){return Err(invalid("Audio resource is not a file").into());}
            (Reader::File(file),Some(info.len()),true,None,path.extension().and_then(|value|value.to_str()).map(str::to_owned))
        }
        Audio::Remote(url)=>{
            let (reader,mime,hint,len,seekable)=Remote::open(url,listener_port,alive)?;
            (reader,len,seekable,mime,hint)
        }
    };
    // Raw ADTS radio data can contain HE-AAC SBR/PS extensions beyond
    // Symphonia's AAC-LC decoder. The packet decoder handles both profiles.
    if hint.as_ref().is_some_and(|hint|matches!(hint.to_ascii_lowercase().as_str(),"aac"|"adts"))
        || mime.as_ref().is_some_and(|mime|matches!(mime.to_ascii_lowercase().as_str(),"audio/aac"|"audio/aacp"|"audio/x-aac")) {
        return Ok(Box::new(AacSource::new(reader)?));
    }
    let mut builder=Decoder::builder().with_data(reader).with_gapless(true);
    if let Some(len)=len {builder=builder.with_byte_len(len);}
    if let Some(mime)=mime {builder=builder.with_mime_type(&mime);}
    if let Some(hint)=hint {builder=builder.with_hint(&hint);}
    Ok(Box::new(builder.with_seekable(seekable).build()?))
}

struct AacSource {
    reader:BufReader<Reader>,decoder:rusty_aac::AacDecoder,
    pcm:std::vec::IntoIter<f32>,rate:u32,channels:u16,eof:bool,
}
impl AacSource {
    fn new(reader:Reader)->Result<Self>{
        let mut source=Self{reader:BufReader::new(reader),decoder:rusty_aac::AacDecoder::new(),pcm:Vec::new().into_iter(),rate:44_100,channels:2,eof:false};
        if !source.fill()?{return Err(invalid("Empty AAC stream").into());}Ok(source)
    }
    fn fill(&mut self)->Result<bool>{
        let mut head=[0u8;7];let mut first=[0u8;1];
        if self.reader.read(&mut first)?==0{return Ok(false);}
        head[0]=first[0];self.reader.read_exact(&mut head[1..])?;
        // ADTS frames are at most 8191 bytes. Bounded resync also skips
        // optional metadata between frames without buffering the live stream.
        let mut skipped=0usize;
        let header=loop {
            if let Ok(header)=rusty_aac::parse_adts(&head){break header;}
            if skipped>=128*1024{return Err(invalid("No AAC frame sync").into());}
            head.rotate_left(1);self.reader.read_exact(&mut head[6..])?;skipped+=1;
        };
        let mut frame=vec![0;header.frame_length];frame[..7].copy_from_slice(&head);
        self.reader.read_exact(&mut frame[7..])?;
        let output=self.decoder.decode(&frame,None)?;
        if output.channels==0||output.sample_rate==0||output.samples.is_empty(){return Err(invalid("Invalid AAC PCM output").into());}
        self.rate=output.sample_rate;self.channels=output.channels;self.pcm=output.samples.into_iter();Ok(true)
    }
}
impl Iterator for AacSource {
    type Item=f32;
    fn next(&mut self)->Option<f32>{
        if self.eof{return None;}
        let sample=self.pcm.next();
        if self.pcm.len()==0 {
            // Prefetch the next frame so Source reports its new sample rate and
            // channel layout before the next span (HE-AAC can signal SBR late).
            if !self.fill().unwrap_or(false){self.eof=true;}
        }
        sample
    }
}
impl Source for AacSource {
    fn current_span_len(&self)->Option<usize>{Some(self.pcm.len())}
    fn channels(&self)->u16{self.channels}
    fn sample_rate(&self)->u32{self.rate}
    fn total_duration(&self)->Option<Duration>{None}
}
