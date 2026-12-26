//! Bounded HLS audio reader. The speaker receives a single MP3 stream after
//! native decoding, regardless of whether authorized input is a direct URL or
//! an unencrypted packed-audio / MPEG-TS HLS playlist.
use super::input::{self, Alive, invalid, checked_url};
use m3u8_rs::{AlternativeMediaType, ByteRange, KeyMethod, MediaPlaylist, MediaSegment, Playlist};
use mpeg2ts_reader::{demultiplex, packet, pes, psi, StreamType, packet_filter_switch};
use reqwest::{blocking::{Client,Response}, header, Url};
use std::{io::{self,Cursor,Read,Seek,SeekFrom}, time::{Duration,Instant}};

const PLAYLIST_MAX:u64=1024*1024;
const SEGMENT_MAX:u64=32*1024*1024;
fn read_limited(response:Response,limit:u64)->input::Result<Vec<u8>> {
    let mut bytes=Vec::new();response.take(limit+1).read_to_end(&mut bytes)?;
    if bytes.len() as u64>limit{return Err(invalid("HLS response exceeds limit").into());}Ok(bytes)
}
fn remote_link(base:&Url,value:&str,port:u16)->input::Result<Url> {
    let url=base.join(value)?;
    if !checked_url(&url,port){return Err(invalid("Invalid HLS media URL").into());}
    // An Internet playlist must not pivot to a local host service. Local
    // streams may continue using their own origin (e.g. an authorized LAN radio).
    let private=|url:&Url|url.host_str().is_some_and(|h|h.eq_ignore_ascii_case("localhost")||h.trim_matches(['[',']']).parse::<std::net::IpAddr>().is_ok_and(|ip|match ip{std::net::IpAddr::V4(ip)=>ip.is_loopback()||ip.is_private()||ip.is_link_local(),std::net::IpAddr::V6(ip)=>ip.is_loopback()||ip.is_unique_local()||ip.is_unicast_link_local()}));
    if private(&url) && url.origin()!=base.origin(){return Err(invalid("HLS playlist points at a different local origin").into());}
    Ok(url)
}
fn get(client:&Client,url:&Url,range:Option<(u64,u64)>)->input::Result<Response> {
    let mut request=client.get(url.clone()).header(header::ACCEPT_ENCODING,"identity");
    if let Some((offset,len))=range {
        let end=offset.checked_add(len).and_then(|end|end.checked_sub(1)).filter(|_|len>0&&len<=SEGMENT_MAX).ok_or_else(||invalid("Invalid HLS byte range"))?;
        request=request.header(header::RANGE,format!("bytes={offset}-{end}"));
    }
    let response=request.send()?.error_for_status()?;
    if range.is_some()&&response.status()!=reqwest::StatusCode::PARTIAL_CONTENT{return Err(invalid("HLS upstream did not honor byte range").into());}
    Ok(response)
}
fn playlist(mut response:Response,client:&Client,port:u16)->input::Result<(Url,MediaPlaylist)> {
    for _ in 0..4 {
        let uri=response.url().clone();let bytes=read_limited(response,PLAYLIST_MAX)?;
        match m3u8_rs::parse_playlist_res(&bytes).map_err(|_|invalid("Invalid HLS playlist"))? {
            Playlist::MediaPlaylist(media)=>return Ok((uri,media)),
            Playlist::MasterPlaylist(master)=>{
                let variant=master.variants.iter().filter(|v|!v.is_i_frame).min_by_key(|v|(v.resolution.is_some(),v.bandwidth)).ok_or_else(||invalid("HLS playlist has no audio variant"))?;
                let selected=variant.audio.as_ref().and_then(|group|master.alternatives.iter().filter(|m|m.media_type==AlternativeMediaType::Audio&&&m.group_id==group&&m.uri.is_some()).max_by_key(|m|m.default).and_then(|m|m.uri.as_deref())).unwrap_or(variant.uri.as_str());
                response=get(client,&remote_link(&uri,selected,port)?,None)?;
            }
        }
    }
    Err(invalid("Too many nested HLS playlists").into())
}

pub(super) struct HlsReader {
    client:Client, url:Url, port:u16, alive:Alive, media:MediaPlaylist,
    next:u64, position:u64, cursor:Cursor<Vec<u8>>, map:Option<(Url,Option<(u64,u64)>)>,
    last_range:Option<(Url,u64)>, hint:Option<&'static str>,
}
impl HlsReader {
    pub(super) fn new(response:Response,client:Client,port:u16,alive:Alive)->input::Result<Self> {
        let (url,media)=playlist(response,&client,port)?;
        let next=media.media_sequence.saturating_add(if media.end_list{0}else{media.segments.len().saturating_sub(3) as u64});
        let mut reader=Self{client,url,port,alive,media,next,position:0,cursor:Cursor::new(Vec::new()),map:None,last_range:None,hint:None};
        if !reader.fill()? {return Err(invalid("HLS playlist is empty").into());}Ok(reader)
    }
    pub(super) fn hint(&self)->Option<&'static str>{self.hint}
    fn range(&mut self,url:&Url,range:Option<&ByteRange>)->input::Result<Option<(u64,u64)>> {
        let Some(range)=range else{self.last_range=None;return Ok(None);};
        let offset=range.offset.or_else(||self.last_range.as_ref().filter(|(previous,_)|previous==url).map(|(_,end)|*end)).ok_or_else(||invalid("Unspecified HLS byte-range offset"))?;
        let end=offset.checked_add(range.length).ok_or_else(||invalid("HLS byte range overflow"))?;
        self.last_range=Some((url.clone(),end));Ok(Some((offset,range.length)))
    }
    fn segment(&mut self,seg:MediaSegment)->input::Result<Vec<u8>> {
        if seg.key.as_ref().is_some_and(|key|key.method!=KeyMethod::None){return Err(invalid("Encrypted HLS is not supported by the native audio worker").into());}
        let url=remote_link(&self.url,&seg.uri,self.port)?;
        let range=self.range(&url,seg.byte_range.as_ref())?;
        let mut data=read_limited(get(&self.client,&url,range)?,SEGMENT_MAX)?;
        if data.first()==Some(&0x47)&&data.get(188)==Some(&0x47){data=demux_ts(&data)?;}
        if let Some(map)=seg.map {
            let map_url=remote_link(&self.url,&map.uri,self.port)?;
            let range=map.byte_range.as_ref().map(|r|(r.offset.unwrap_or(0),r.length));
            let item=(map_url,range);
            if self.map.as_ref()!=Some(&item) {
                let mut init=read_limited(get(&self.client,&item.0,item.1)?,SEGMENT_MAX)?;
                if init.len().saturating_add(data.len())>SEGMENT_MAX as usize{return Err(invalid("HLS initialization exceeds limit").into());}
                init.extend_from_slice(&data);data=init;self.map=Some(item);
            }
            self.hint=Some("mp4");
        }else{
            // Packed HLS streams can carry an ID3 timestamp tag at the start
            // of each segment, outside the audio elementary stream.
            let skip=rump3::id3v2_len(&data).min(data.len());
            if skip>0{data.drain(..skip);}
            let adts=data.len()>=2&&data[0]==0xff&&(data[1]&0xf6)==0xf0;
            if self.hint.is_none(){self.hint=Some(if adts{"aac"}else{"mp3"});}
        }
        if data.is_empty(){return Err(invalid("No audio data in HLS segment").into());}Ok(data)
    }
    fn fill(&mut self)->input::Result<bool> {
        let start=Instant::now();
        loop {
            if !(self.alive)(){return Err(io::Error::new(io::ErrorKind::Interrupted,"HLS cancelled").into());}
            self.next=self.next.max(self.media.media_sequence);
            if let Some(segment)=self.media.segments.get((self.next-self.media.media_sequence) as usize).cloned(){
                self.next=self.next.saturating_add(1);self.cursor=Cursor::new(self.segment(segment)?);return Ok(true);
            }
            if self.media.end_list{return Ok(false);}
            if start.elapsed()>Duration::from_secs(30){return Err(io::Error::new(io::ErrorKind::TimedOut,"HLS playlist stopped advancing").into());}
            let delay=Duration::from_millis(self.media.target_duration.saturating_mul(500).clamp(500,3000));let until=Instant::now()+delay;
            while Instant::now()<until{if !(self.alive)(){return Err(io::Error::new(io::ErrorKind::Interrupted,"HLS cancelled").into());}std::thread::sleep(Duration::from_millis(50));}
            let (url,media)=playlist(get(&self.client,&self.url,None)?,&self.client,self.port)?;self.url=url;self.media=media;
        }
    }
}
impl Read for HlsReader {
    fn read(&mut self,buf:&mut [u8])->io::Result<usize> {
        if buf.is_empty(){return Ok(0);}
        if !(self.alive)(){return Err(io::Error::new(io::ErrorKind::Interrupted,"HLS cancelled"));}
        let mut count=self.cursor.read(buf)?;
        if count==0&&self.fill().map_err(io::Error::other)?{count=self.cursor.read(buf)?;}
        self.position+=count as u64;Ok(count)
    }
}
impl Seek for HlsReader {
    fn seek(&mut self,pos:SeekFrom)->io::Result<u64>{
        if matches!(pos,SeekFrom::Current(0))||matches!(pos,SeekFrom::Start(n) if n==self.position){Ok(self.position)}else{Err(io::Error::new(io::ErrorKind::Unsupported,"HLS audio is a forward-only stream"))}
    }
}

packet_filter_switch! {
    AudioFilter<AudioDemux> {
        Pes:pes::PesPacketFilter<AudioDemux,AudioPayload>,
        Pat:demultiplex::PatPacketFilter<AudioDemux>,
        Pmt:demultiplex::PmtPacketFilter<AudioDemux>,
        Null:demultiplex::NullPacketFilter<AudioDemux>,
    }
}
pub struct AudioDemux {changes:demultiplex::FilterChangeset<AudioFilter>,pid:Option<packet::Pid>,bytes:Vec<u8>}
impl demultiplex::DemuxContext for AudioDemux {
    type F=AudioFilter;
    fn filter_changeset(&mut self)->&mut demultiplex::FilterChangeset<Self::F>{&mut self.changes}
    fn construct(&mut self,request:demultiplex::FilterRequest<'_,'_>)->Self::F {
        match request {
            demultiplex::FilterRequest::ByPid(psi::pat::PAT_PID)=>AudioFilter::Pat(demultiplex::PatPacketFilter::default()),
            demultiplex::FilterRequest::Pmt{pid,program_number}=>AudioFilter::Pmt(demultiplex::PmtPacketFilter::new(pid,program_number)),
            demultiplex::FilterRequest::ByStream{stream_type,stream_info,..} if matches!(stream_type,StreamType::ADTS|StreamType::ISO_11172_AUDIO|StreamType::ISO_138183_AUDIO)=>{
                let pid=stream_info.elementary_pid();
                let selected=*self.pid.get_or_insert(pid);
                if selected==pid{AudioFilter::Pes(pes::PesPacketFilter::new(AudioPayload))}else{AudioFilter::Null(demultiplex::NullPacketFilter::default())}
            }
            _=>AudioFilter::Null(demultiplex::NullPacketFilter::default()),
        }
    }
}
pub struct AudioPayload;
impl pes::ElementaryStreamConsumer<AudioDemux> for AudioPayload {
    fn start_stream(&mut self,_:&mut AudioDemux){}
    fn begin_packet(&mut self,ctx:&mut AudioDemux,header:pes::PesHeader){
        match header.contents(){pes::PesContents::Parsed(Some(parsed))=>ctx.bytes.extend_from_slice(parsed.payload()),pes::PesContents::Payload(bytes)=>ctx.bytes.extend_from_slice(bytes),_=>{}}
    }
    fn continue_packet(&mut self,ctx:&mut AudioDemux,bytes:&[u8]){ctx.bytes.extend_from_slice(bytes);}
    fn end_packet(&mut self,_:&mut AudioDemux){}
    fn continuity_error(&mut self,_:&mut AudioDemux){}
}
fn demux_ts(data:&[u8])->input::Result<Vec<u8>> {
    let mut ctx=AudioDemux{changes:demultiplex::FilterChangeset::default(),pid:None,bytes:Vec::new()};
    let mut parser=demultiplex::Demultiplex::new(&mut ctx);parser.push(&mut ctx,data);
    if ctx.bytes.is_empty(){return Err(invalid("HLS MPEG-TS has no supported AAC/MP3 audio stream").into());}Ok(ctx.bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::{BufRead,BufReader,Write},net::TcpListener,sync::{Arc,atomic::{AtomicBool,Ordering}}};
    fn crc32(bytes:&[u8])->u32{let mut crc=0xffffffffu32;for byte in bytes{crc^=u32::from(*byte)<<24;for _ in 0..8{crc=if crc&0x80000000!=0{(crc<<1)^0x04c11db7}else{crc<<1};}}crc}
    fn section(mut bytes:Vec<u8>)->Vec<u8>{bytes.extend_from_slice(&crc32(&bytes).to_be_bytes());let mut result=vec![0];result.extend(bytes);result}
    fn packet(pid:u16,start:bool,continuity:u8,payload:&[u8])->Vec<u8>{
        assert!(payload.len()<=184);let mut bytes=vec![0x47,((pid>>8) as u8&0x1f)|if start{0x40}else{0},pid as u8,0x10|(continuity&15)];
        if payload.len()<184{let adaptation=183-payload.len();bytes[3]|=0x20;bytes.push(adaptation as u8);if adaptation>0{bytes.push(0);bytes.resize(4+1+adaptation,0xff);}}
        bytes.extend_from_slice(payload);assert_eq!(bytes.len(),188);bytes
    }
    fn mux_audio(mp3:&[u8])->Vec<u8>{
        let pat=section(vec![0,0xb0,13,0,1,0xc1,0,0,0,1,0xe1,0]);
        let pmt=section(vec![2,0xb0,18,0,1,0xc1,0,0,0xe1,1,0xf0,0,3,0xe1,1,0xf0,0]);
        let mut ts=packet(0,true,0,&pat);ts.extend(packet(0x100,true,0,&pmt));
        for (pes_index,chunk) in mp3.chunks(60000).enumerate(){
            let mut pes=vec![0,0,1,0xc0];pes.extend_from_slice(&((chunk.len()+3) as u16).to_be_bytes());pes.extend([0x80,0,0]);pes.extend_from_slice(chunk);
            for (i,bytes) in pes.chunks(184).enumerate(){ts.extend(packet(0x101,i==0,(pes_index*400+i) as u8,bytes));}
        }ts
    }
    #[test]
    fn native_hls_ts_and_adts_to_mp3(){
        let pcm=vec![0f32;44100*2];
        let mut mp3=Vec::new();let mut enc=rump3::Encoder::new(44100,2,rump3::EncoderOptions{info_frame:false,bitrate:Some(rump3::BitrateMode::Cbr(192)),..Default::default()}).unwrap();enc.encode(&pcm,&mut mp3).unwrap();enc.finish(&mut mp3).unwrap();
        let ts=mux_audio(&mp3);assert_eq!(demux_ts(&ts).unwrap(),mp3);
        let mut aac=rusty_aac::AacEncoder::new(rusty_aac::AacEncoderConfig{bitrate_bps:128000,..Default::default()});aac.push_pcm(&pcm,2,44100).unwrap();aac.finish();let mut adts=Vec::new();while let Ok(packet)=aac.next_packet(){adts.extend(rusty_aac::write_adts_header(&rusty_aac::AdtsHeader{object_type:2,sample_rate:44100,channels:2,frame_length:7+packet.data.len(),header_len:7}));adts.extend(packet.data);}
        let listener=TcpListener::bind("127.0.0.1:0").unwrap();listener.set_nonblocking(true).unwrap();let address=listener.local_addr().unwrap();let alive=Arc::new(AtomicBool::new(true));let running=alive.clone();
        let server=std::thread::spawn(move||{while running.load(Ordering::Acquire){let Ok((mut socket,_))=listener.accept()else{std::thread::sleep(Duration::from_millis(5));continue;};socket.set_read_timeout(Some(Duration::from_secs(1))).unwrap();let mut line=String::new();let mut input=BufReader::new(socket.try_clone().unwrap());if input.read_line(&mut line).is_err(){continue;}let target=line.split_whitespace().nth(1).unwrap_or_default();let (mime,body):(&str,Vec<u8>)=match target{
                "/ts.m3u8"=>("application/vnd.apple.mpegurl",b"#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXTINF:1.0,\nsegment.ts\n#EXT-X-ENDLIST\n".to_vec()),
                "/aac.m3u8"=>("application/vnd.apple.mpegurl",b"#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXTINF:1.0,\nsegment.aac\n#EXT-X-ENDLIST\n".to_vec()),
                "/segment.ts"=>("video/mp2t",ts.clone()),"/segment.aac"=>("audio/aac",adts.clone()),_=>continue};
            let mut header=String::new();loop{header.clear();if input.read_line(&mut header).unwrap_or(0)==0||header=="\r\n"{break;}}
            let _=write!(socket,"HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",body.len());let _=socket.write_all(&body);let _=socket.flush();
            // Explicit FIN avoids a Windows abort on the test server dropping a socket.
            let _=socket.shutdown(std::net::Shutdown::Write);
            let mut drain=[0u8;1024];while input.read(&mut drain).is_ok_and(|read|read>0){}
        }});
        for name in ["ts.m3u8","aac.m3u8","segment.aac"] {
            let mut data=Vec::new();let source=crate::plugin_host::audio_transcode_service::Audio::Remote(format!("http://{address}/{name}").parse().unwrap());
            crate::plugin_host::audio_transcode_service::render_stream(&source,crate::plugin_host::audio_transcode_service::Options{seek:0.0,speed:1.0,normalize:false},0,||true,|chunk|{data.extend_from_slice(chunk);Ok(())}).unwrap();
            let decoded=rump3::decode_all(&data).unwrap();assert!(decoded.samples.len()>44100,"{name}: too few decoded samples");assert!(decoded.samples.iter().all(|value|value.abs()<0.001),"{name}: silence changed");eprintln!("native network audio {name}: {} samples",decoded.samples.len());
        }
        alive.store(false,Ordering::Release);server.join().unwrap();
    }
}
