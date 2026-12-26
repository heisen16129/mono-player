//! Rust-native transcoding inside the authenticated plugin HTTP worker.
pub(super) use crate::plugin_host::audio_transcode_service::{Options,TempAudio};
use crate::plugin_host::audio_transcode_service as audio_service;
use super::{revoked, source::{response_builder, Audio}, stream, Route};
use axum::{body::{Body, Bytes}, http::{header, HeaderMap, Method, StatusCode}, response::{IntoResponse, Response}};
use std::{
    collections::HashMap,
    sync::{Arc, atomic::{AtomicBool, Ordering}},
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, Mutex, OnceCell, Semaphore};

// When a request times out or disconnects, stop its blocking encoder as soon
// as a bounded decode/encode chunk completes. A dropped receiver also unblocks
// the worker if it was waiting for HTTP backpressure.
struct Cancellation(Arc<AtomicBool>);
impl Cancellation {fn new()->Self{Self(Arc::new(AtomicBool::new(false)))}}
impl Drop for Cancellation {fn drop(&mut self){self.0.store(true,Ordering::Release);}}

struct Seek {
    source: Audio,
    options: Options,
    expires: Instant,
    file: OnceCell<Arc<TempAudio>>,
}

pub(super) struct Transcodes {
    jobs: Arc<Semaphore>,
    seek: Mutex<HashMap<String, Arc<Seek>>>,
}

impl Default for Transcodes {
    fn default() -> Self {
        Self { jobs: Arc::new(Semaphore::new(4)), seek: Mutex::default() }
    }
}

impl Transcodes {
    pub(super) async fn prune(&self) {
        let now = Instant::now();
        self.seek.lock().await.retain(|_, job| job.expires > now);
    }

    pub(super) async fn respond(
        &self, route: Route, audio: Audio, options: Options, key: Option<String>, method: &Method, headers: &HeaderMap,
    ) -> Response {
        if let Some(key) = key {
            let result = self.prepared(&route, audio, options, key).await;
            return match result {
                Ok(asset) => stream(route, &asset.path.clone(), method, headers, Some(asset)).await,
                Err(status) => status.into_response(),
            };
        }

        let reply = response_builder().header(header::CONTENT_TYPE, "audio/mpeg")
            .header(header::ACCEPT_RANGES, "none");
        if method == Method::HEAD {
            return reply.body(Body::empty()).unwrap_or_else(|_| StatusCode::BAD_GATEWAY.into_response());
        }
        let Ok(permit) = self.jobs.clone().try_acquire_owned() else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        let cancel=Cancellation::new();let cancelled=cancel.0.clone();
        let live=route.clone();let port=route.port();
        let (tx,mut rx)=mpsc::channel::<Result<Bytes,std::io::Error>>(4);
        tokio::task::spawn_blocking(move || {
            let _permit=permit;
            let result=audio_service::render_stream(&audio,options,port,move ||live.alive()&&!cancelled.load(Ordering::Acquire),|data| {
                // At most four bounded MP3 chunks can be queued at a time.
                for chunk in data.chunks(64*1024) {
                    tx.blocking_send(Ok(Bytes::copy_from_slice(chunk))).map_err(|_|std::io::Error::new(std::io::ErrorKind::BrokenPipe,"Speaker disconnected"))?;
                } Ok(())
            });
            if let Err(error)=result {let _=tx.blocking_send(Err(std::io::Error::other(error.to_string())));}
        });
        // Do not advertise a successful response until the decoder/encoder has
        // produced its first real frame.
        let first=tokio::select! {
            result=tokio::time::timeout(Duration::from_secs(20),rx.recv())=>result,
            _=revoked(route.clone())=>return StatusCode::SERVICE_UNAVAILABLE.into_response(),
        };
        let Ok(Some(Ok(first)))=first else{return StatusCode::BAD_GATEWAY.into_response();};
        let body=Body::from_stream(futures_util::stream::try_unfold((route,rx,cancel,Some(first)), |(route,mut rx,cancel,first)|async move {
            if let Some(data)=first{return Ok(Some((data,(route,rx,cancel,None))));}
            let result=tokio::select! {
                result=tokio::time::timeout(Duration::from_secs(30),rx.recv())=>result.map_err(std::io::Error::other)?,
                _=revoked(route.clone())=>return Err(std::io::Error::other("Media route revoked")),
            };
            match result {Some(Ok(data))=>Ok(Some((data,(route,rx,cancel,None)))),Some(Err(error))=>Err(error),None=>Ok(None)}
        }));
        reply.body(body).unwrap_or_else(|_| StatusCode::BAD_GATEWAY.into_response())
    }

    async fn prepared(
        &self, route: &Route, audio: Audio, options: Options, key: String,
    ) -> Result<Arc<TempAudio>, StatusCode> {
        let job = {
            let mut cache = self.seek.lock().await;
            let now = Instant::now();
            cache.retain(|_, job| job.expires > now);
            if let Some(existing) = cache.get(&key) {
                if existing.source != audio || existing.options != options {
                    return Err(StatusCode::CONFLICT);
                }
                existing.clone()
            } else {
                if cache.len() >= 16 {
                    return Err(StatusCode::SERVICE_UNAVAILABLE);
                }
                let job = Arc::new(Seek {
                    source: audio, options, expires: now + Duration::from_secs(600), file: OnceCell::new(),
                });
                cache.insert(key.clone(), job.clone());
                job
            }
        };
        let asset = job.file.get_or_try_init(|| async {
            let permit=self.jobs.clone().try_acquire_owned().map_err(|_|StatusCode::SERVICE_UNAVAILABLE)?;
            let file=Arc::new(TempAudio::new().map_err(|_|StatusCode::SERVICE_UNAVAILABLE)?);
            let asset=file.clone();let source=job.source.clone();let options=job.options;
            let cancel=Cancellation::new();let cancelled=cancel.0.clone();let live=route.clone();let port=route.port();
            let task=tokio::task::spawn_blocking(move || {
                let _permit=permit;
                audio_service::render_file(&source,options,port,&asset,move ||live.alive()&&!cancelled.load(Ordering::Acquire))
            });
            let result=tokio::select! {
                result=tokio::time::timeout(Duration::from_secs(20),task)=>result,
                _=revoked(route.clone())=>return Err(StatusCode::SERVICE_UNAVAILABLE),
            };
            if !matches!(result,Ok(Ok(Ok(())))){return Err(StatusCode::BAD_GATEWAY);}
            Ok(file)
        }).await;
        if asset.is_err() {
            let mut cache = self.seek.lock().await;
            if cache.get(&key).is_some_and(|entry| Arc::ptr_eq(entry, &job))
                && Arc::strong_count(&job) <= 2
            {
                cache.remove(&key);
            }
        }
        asset.cloned()
    }
}

