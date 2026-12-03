use crate::plugin_host::artwork::models::CoverImage;
use std::{io::Read,time::Instant};
use tauri::Url;

const MAX_BYTES:usize=32*1024*1024;
fn check(deadline:Instant,active:&mut impl FnMut()->Result<(),String>)->Result<(),String>{
    active()?;
    if Instant::now()>=deadline{return Err("Cover request deadline exceeded".into());}Ok(())
}
fn read_body(mut reader:impl Read,deadline:Instant,active:&mut impl FnMut()->Result<(),String>)->Result<Vec<u8>,String>{
    let mut data=Vec::new();let mut buffer=[0u8;64*1024];
    loop{
        check(deadline,active)?;
        let remaining=(MAX_BYTES+1-data.len()).min(buffer.len());
        let count=reader.read(&mut buffer[..remaining]).map_err(|error|error.to_string())?;
        check(deadline,active)?;
        if count==0{return Ok(data);}
        if data.len()+count>MAX_BYTES{return Err("Cover image exceeds capacity".into());}
        data.extend_from_slice(&buffer[..count]);
    }
}
pub(crate) fn read_remote_cover_until(url:&str,deadline:Instant,mut active:impl FnMut()->Result<(),String>)->Result<CoverImage,String>{
    check(deadline,&mut active)?;
    if url.len()>32768{return Err("Cover URL exceeds capacity".into());}
    let url=Url::parse(url.trim()).map_err(|error|error.to_string())?;
    if !matches!(url.scheme(),"http"|"https"){return Err("Cover URL requires HTTP or HTTPS".into());}
    let client=reqwest::blocking::Client::builder().timeout(deadline.saturating_duration_since(Instant::now())).user_agent("Mono Player/0.1.0").build().map_err(|error|error.to_string())?;
    check(deadline,&mut active)?;
    let response=client.get(url).send().and_then(|response|response.error_for_status()).map_err(|error|error.to_string())?;
    let data=read_body(response,deadline,&mut active)?;
    let format=image::guess_format(&data).map_err(|_|"Unsupported cover image format".to_string())?;
    check(deadline,&mut active)?;Ok(CoverImage{mime_type:format.to_mime_type().to_owned(),data})
}


