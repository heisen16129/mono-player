use super::ReporterOptions;
use bytes::Bytes;
use http::{Request,Response};
use opentelemetry_http::{HttpClient,HttpError};
use std::{fmt,io::Read,sync::{Arc,Weak,Condvar,Mutex,atomic::{AtomicBool,Ordering}},time::{Duration,Instant,SystemTime,UNIX_EPOCH}};
#[derive(Default)]
pub(super) struct Cancellation {pub stopped:AtomicBool,lock:Mutex<()>,wake:Condvar}
impl Cancellation {
    pub fn stop(&self){self.stopped.store(true,Ordering::Release);self.wake.notify_all();}
    fn wait(&self,duration:Duration)->bool{let guard=self.lock.lock().unwrap();let _guard=self.wake.wait_timeout_while(guard,duration,|_|!self.stopped.load(Ordering::Acquire)).unwrap();!self.stopped.load(Ordering::Acquire)}
}
pub(super) struct Transport {client:reqwest::blocking::Client,options:ReporterOptions,cancel:Arc<Cancellation>,provider:Weak<AtomicBool>}
impl fmt::Debug for Transport {fn fmt(&self,f:&mut fmt::Formatter<'_>)->fmt::Result{f.write_str("OTLP transport (configuration redacted)")}}
fn failure()->HttpError{Box::new(std::io::Error::other("OTLP export failed"))}
impl Transport {
    pub(super) fn new(options:ReporterOptions,cancel:Arc<Cancellation>,provider:Weak<AtomicBool>)->Result<Self,HttpError>{
        let client=reqwest::blocking::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_millis(options.timeout_ms)).build().map_err(|_|failure())?;
        Ok(Self{client,options,cancel,provider})
    }
}
#[async_trait::async_trait]
impl HttpClient for Transport {
    async fn send_bytes(&self,request:Request<Bytes>)->Result<Response<Bytes>,HttpError>{
        let deadline=Instant::now()+Duration::from_millis(self.options.timeout_ms);
        if request.body().len()>self.options.max_batch_bytes+65536{return Err(failure());}
        // SDK 0.32 has no explicit Compression::None. Force its internal gzip, then
        // normalize the wire here so ambient OTel compression cannot affect a channel.
        let compressed=request.headers().get("content-encoding").is_some_and(|value|value=="gzip");
        let body=if compressed && self.options.compression=="none"{
            let mut bytes=Vec::new();flate2::read::GzDecoder::new(request.body().as_ref()).take(self.options.max_batch_bytes as u64+1).read_to_end(&mut bytes).map_err(|_|failure())?;
            if bytes.len()>self.options.max_batch_bytes{return Err(failure());}Bytes::from(bytes)
        }else{request.body().clone()};
        for attempt in 0..self.options.max_attempts{
            if Instant::now()>=deadline || self.cancel.stopped.load(Ordering::Acquire) || !self.provider.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)){return Err(failure());}
            // Ignore ambient SDK endpoint/headers/credentials; only the owning channel's explicit configuration is used.
            let mut builder=self.client.post(&self.options.endpoint).timeout(deadline.saturating_duration_since(Instant::now())).header("content-type","application/json").body(body.clone());
            if compressed && self.options.compression=="gzip"{builder=builder.header("content-encoding","gzip");}
            for(name,value)in &self.options.headers{builder=builder.header(name,value);}
            let response=builder.send();
            let mut delay=100u64.saturating_mul(1u64<<attempt)+SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().subsec_millis() as u64%50;
            if let Ok(response)=response{
                let status=response.status();
                if status.is_success(){
                    let mut bytes=Vec::new();response.take(65537).read_to_end(&mut bytes).map_err(|_|failure())?;
                    if bytes.len()>65536{return Err(failure());}
                    if !bytes.is_empty(){
                        let value:serde_json::Value=serde_json::from_slice(&bytes).map_err(|_|failure())?;if !value.is_object(){return Err(failure());}
                        if let Some(partial)=value.get("partialSuccess"){
                            let rejected=partial["rejectedLogRecords"].as_u64().or_else(||partial["rejectedLogRecords"].as_str().and_then(|value|value.parse().ok())).unwrap_or(0);
                            if rejected>0 || partial["errorMessage"].as_str().is_some_and(|text|!text.is_empty()){return Err(failure());}
                        }
                    }
                    return Response::builder().status(status.as_u16()).body(Bytes::from(bytes)).map_err(|_|failure());
                }
                if !matches!(status.as_u16(),429|502|503|504){return Err(failure());}
                if let Some(value)=response.headers().get("retry-after").and_then(|value|value.to_str().ok()){
                    if let Ok(seconds)=value.parse::<u64>(){delay=seconds.saturating_mul(1000).min(10000);}
                    else if let Ok(time)=chrono::DateTime::parse_from_rfc2822(value){delay=time.timestamp_millis().saturating_sub(chrono::Utc::now().timestamp_millis()).max(0) as u64;delay=delay.min(10000);}
                }
            }
            if attempt+1==self.options.max_attempts || !self.cancel.wait(Duration::from_millis(delay).min(deadline.saturating_duration_since(Instant::now()))){return Err(failure());}
        }Err(failure())
    }
}
