use super::*;
use super::super::fault::{PlaybackFault,PlaybackResult};
use crate::models::plugin_host::time::MediaSeconds;
use std::sync::{atomic::AtomicUsize,mpsc::{self,Receiver,TryRecvError}};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct StagedSource {
    token: String,
    source: String,
    position: MediaSeconds,
    cache_identity: Option<OnlineAudioCacheIdentity>,
    #[serde(default)]
    fade: bool,
    fade_duration_ms: Option<u64>,
    file: Option<crate::plugin_host::storage_files::ReadDescriptor>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Activation { token: String }

pub(super) struct OnlineSource {
    pub decoder: Decoder<StreamingHttpReader>,
    pub duration: Option<Duration>,
    pub cache: PathBuf,
    pub stream: Arc<(Mutex<StreamingHttpState>, Condvar)>,
    pub position: Duration,
}

pub(super) fn decode_online(source:String,cache_dir:PathBuf,identity:Option<OnlineAudioCacheIdentity>,
    position:Duration,cancelled:Arc<AtomicBool>)->PlaybackResult<OnlineSource>{
    if cancelled.load(Ordering::Acquire){return Err(PlaybackFault::superseded("audio-decode-token"));}
    let result=(||->Result<OnlineSource,String>{
        let reader=StreamingHttpReader::open_cancelable(source,cache_dir,identity,cancelled.clone())?;
        let stream=reader.shared_state();let cache=reader.cache_path();
        let bytes=stream.0.lock().map_err(|_|"Stream unavailable")?.content_length;
        let mut builder=Decoder::builder().with_data(reader);
        if let Some(bytes)=bytes{builder=builder.with_byte_len(bytes);}
        let mut decoder=build_stream_decoder(builder)?;
        let duration=source_total_duration(&decoder,"http-stream");
        if !position.is_zero(){decoder.try_seek(position).map_err(|error|error.to_string())?;}
        Ok(OnlineSource{decoder,duration,cache,stream,position})
    })();
    if cancelled.load(Ordering::Acquire){return Err(PlaybackFault::superseded("audio-decode-token"));}
    result.map_err(Into::into)
}

// Staged requests are inert. A background decoder can never publish or attach
// its audio to the output mixer without a fresh explicit activation token.
static IN_FLIGHT:AtomicUsize=AtomicUsize::new(0);
struct Permit;
impl Permit {
    fn acquire()->Result<Self,String>{IN_FLIGHT.fetch_update(Ordering::AcqRel,Ordering::Acquire,|n|(n<8).then_some(n+1)).map_err(|_|"Too many retiring online playback preparations".to_string())?;Ok(Self)}
}
impl Drop for Permit{fn drop(&mut self){IN_FLIGHT.fetch_sub(1,Ordering::AcqRel);}}
struct Pending {
    request: Option<StagedSource>,
    receiver: Option<Receiver<PlaybackResult<OnlineSource>>>,
    decoded: Option<OnlineSource>,
    cancelled: Option<Arc<AtomicBool>>,
}
impl Drop for Pending {fn drop(&mut self){if let Some(cancelled)=self.cancelled.take(){cancelled.store(true,Ordering::Release);}}}
#[derive(Default)]
pub(super) struct Staging(Option<Pending>);
impl Staging {
    pub(super) fn prepare(&mut self, value: Value, cache_dir:&str) -> PlaybackResult<Value> {
        let source:StagedSource=serde_json::from_value(value).map_err(|_|"Invalid staged source")?;
        if uuid::Uuid::parse_str(&source.token).is_err() || source.source.trim().is_empty(){return Err("Invalid staged source".into());}
        self.0=None;
        let mut pending=Pending{request:Some(source),receiver:None,decoded:None,cancelled:None};
        let source=pending.request.as_ref().unwrap();
        let online=source.source.starts_with("http://")||source.source.starts_with("https://");
        if online{
            let permit=Permit::acquire()?;
            let cancelled=Arc::new(AtomicBool::new(false));let cancel=cancelled.clone();
            let url=source.source.clone();let identity=source.cache_identity.clone();let cache=PathBuf::from(cache_dir);
            let position=Duration::from_secs_f64(f64::from(source.position));
            let (send,receiver)=mpsc::channel();
            thread::Builder::new().name("audio-prepare-online".into()).spawn(move||{
                let _permit=permit;
                let result=catch_unwind(AssertUnwindSafe(||decode_online(url,cache,identity,position,cancel)))
                    .unwrap_or_else(|_|Err("Online audio decoder failed".into()));
                let _=send.send(result);
            }).map_err(|error|error.to_string())?;
            pending.receiver=Some(receiver);pending.cancelled=Some(cancelled);
        }
        self.0=Some(pending);
        Ok(json!({"ready":!online}))
    }
    pub(super) fn cancel(&mut self,token:Option<&str>){
        if token.is_none()||self.0.as_ref().and_then(|p|p.request.as_ref()).is_some_and(|r|Some(r.token.as_str())==token){self.0=None;}
    }
    pub(super) fn status(&mut self,value:Value)->PlaybackResult<Value>{
        let token:Activation=serde_json::from_value(value).map_err(|_|"Invalid staged source token")?;
        let pending=self.0.as_mut().filter(|p|p.request.as_ref().is_some_and(|r|r.token==token.token)).ok_or_else(||PlaybackFault::superseded("audio-stage-token"))?;
        if let Some(receiver)=pending.receiver.as_ref(){
            match receiver.try_recv(){
                Ok(Ok(decoded))=>{pending.receiver=None;pending.decoded=Some(decoded);},
                Ok(Err(error))=>{self.0=None;return Err(error);},
                Err(TryRecvError::Disconnected)=>{self.0=None;return Err("Audio preparation stopped".into());},
                Err(TryRecvError::Empty)=>return Ok(json!({"ready":false})),
            }
        }
        Ok(json!({"ready":true}))
    }
    pub(super) fn activate(&mut self,backend:&mut AudioBackend,value:Value)->PlaybackResult<()>{
        if self.status(value)?["ready"]!=true{return Err("Audio source is still preparing".into());}
        let mut pending=self.0.take().ok_or("No staged source")?;
        let source=pending.request.take().ok_or("No staged source")?;
        if let Some(decoded)=pending.decoded.take(){
            backend.activate_online(decoded,source.source,source.fade,source.fade_duration_ms)?;
            // Ownership has moved to the active decoder; don't cancel its reader.
            pending.cancelled.take();
        }else{
            let descriptor=source.file.ok_or("Local playback requires a file session")?;
            let decoder=session_media::decode(descriptor)?;
            backend.start_local_decoder(decoder,source.source,source.fade,source.fade_duration_ms,false)?;
            let position=f64::from(source.position);if position>0.0{backend.seek(position)?;}
        }
        Ok(())
    }
}


#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn old_token_cannot_activate_or_cancel_new_staged_source(){
        let mut staging=Staging::default();let old=uuid::Uuid::new_v4().to_string();let new=uuid::Uuid::new_v4().to_string();
        let source=|token:&str|json!({"token":token,"source":"fixture.wav","position":0.0,"cacheIdentity":null,"file":null});
        staging.prepare(source(&old),"").unwrap();staging.prepare(source(&new),"").unwrap();
        let error=staging.status(json!({"token":old})).unwrap_err().into_host();
        assert_eq!(error.code,crate::models::plugin_host::ErrorCode::Cancelled);
        staging.cancel(Some(&old));
        assert_eq!(staging.status(json!({"token":new})).unwrap()["ready"],true);
    }
}
