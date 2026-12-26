use super::{AudioBackend, Value, json};
use crate::plugin_host::{
    storage_files::TaskFiles,
    track_mix_format::{Layout, CACHE_LAYOUT, CHUNK_SECONDS, MAX_CACHE_BYTES, MAX_CHUNKS},
};
use std::{
    collections::VecDeque,
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}},
    time::Duration,
};

struct MixChunk { index: usize, samples: Vec<u8> }
struct StreamCache { session: String, chunks: VecDeque<MixChunk>, bytes: usize }
impl StreamCache {
    fn new(session: String) -> Self { Self { session, chunks: VecDeque::new(), bytes: 0 } }
    fn insert(&mut self, index: usize, samples: Vec<u8>, limit: usize) -> Vec<MixChunk> {
        let mut retired = Vec::new();
        if let Some(pos) = self.chunks.iter().position(|chunk| chunk.index == index) {
            let old = self.chunks.remove(pos).unwrap(); self.bytes -= old.samples.len(); retired.push(old);
        }
        self.bytes += samples.len(); self.chunks.push_back(MixChunk { index, samples });
        while self.bytes > limit || self.chunks.len() > MAX_CHUNKS {
            let Some(old) = self.chunks.pop_front() else { break; };
            self.bytes -= old.samples.len(); retired.push(old);
        }
        retired
    }
    fn chunk(&self, index: usize) -> Option<&MixChunk> { self.chunks.iter().find(|chunk| chunk.index == index) }
}

enum MixSamples { Complete(Vec<u8>), Stream(StreamCache) }
impl MixSamples {
    fn frame(&self, layout: &Layout, index: usize) -> Option<&[u8]> {
        let (samples, offset) = match self {
            Self::Complete(samples) => (samples, index),
            Self::Stream(cache) => (&cache.chunk(index / layout.chunk_frames())?.samples, index % layout.chunk_frames()),
        };
        let offset = offset.checked_mul(layout.frame_bytes())?;
        samples.get(offset..offset.checked_add(layout.frame_bytes())?)
    }
    fn stream_edge(&self, layout: &Layout, index: usize) -> f32 {
        let Self::Stream(cache) = self else { return 1.; };
        let chunk_index = index / layout.chunk_frames();
        let Some(chunk) = cache.chunk(chunk_index) else { return 0.; };
        let frames = chunk.samples.len() / layout.frame_bytes();
        let remaining = frames.saturating_sub(index % layout.chunk_frames());
        if frames == layout.chunk_frames() && cache.chunk(chunk_index + 1).is_some() { return 1.; }
        (remaining as f32 / (layout.format.sample_rate as f32 * 0.05)).min(1.)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct MixProvider { plugin: String, instance: String }
impl MixProvider {
    fn from_params(params: &Value) -> Result<Self, String> {
        Ok(Self {
            plugin: params["provider"].as_str().filter(|id| !id.is_empty()).ok_or("Missing authorized mix provider")?.to_owned(),
            instance: params["providerInstance"].as_str().filter(|id| !id.is_empty()).ok_or("Missing authorized mix provider instance")?.to_owned(),
        })
    }
}

struct Mix { source: String, provider: MixProvider, layout: Layout, samples: MixSamples, gains: Vec<f32>, bypass: bool }
impl Mix {
    fn new(source: &str, provider: MixProvider, layout: Layout, samples: MixSamples, bypass: bool) -> Self {
        let gains = layout.default_gains(); Self { source: source.to_owned(), provider, layout, samples, gains, bypass }
    }
    fn set_gains(&mut self, params: &Value) -> Result<(), String> {
        let gains = params["gains"].as_object().ok_or("Invalid mix gains")?;
        if gains.len() > self.layout.tracks.len() { return Err("Too many mix gains".into()); }
        let mut next = self.gains.clone();
        for (id, gain) in gains {
            let index = self.layout.tracks.iter().position(|track| &track.id == id).ok_or("Unknown mix track ID")?;
            next[index] = gain.as_f64().filter(|g| (0.0..=2.0).contains(g)).ok_or("Invalid mix gain")? as f32;
        }
        self.gains = next;
        if let Some(bypass) = params["bypass"].as_bool() { self.bypass = bypass; }
        else if !gains.is_empty() { self.bypass = false; }
        Ok(())
    }
}

#[derive(Default)]
pub(super) struct Mixer { active: AtomicBool, data: Mutex<Option<Mix>> }
impl Mixer {
    fn insert_stream(&self, source: &str, provider: MixProvider, layout: Layout, session: String, index: usize, samples: Vec<u8>, append_only: bool, bypass: bool) -> Result<(), String> {
        let mut data = self.data.lock().map_err(|_| "Track mixer unavailable")?;
        let same = data.as_ref().is_some_and(|mix| mix.source == source && mix.provider == provider && mix.layout == layout && matches!(&mix.samples, MixSamples::Stream(stream) if stream.session == session));
        if append_only && !same { return Err("Mix stream is no longer active or the track format changed".into()); }
        let previous = if !same { data.replace(Mix::new(source, provider, layout, MixSamples::Stream(StreamCache::new(session)), bypass)) } else { None };
        let mut retired = Vec::new();
        if let Some(Mix { samples: MixSamples::Stream(stream), .. }) = data.as_mut() { retired = stream.insert(index, samples, MAX_CACHE_BYTES); }
        self.active.store(true, Ordering::Release);
        drop(data); drop(previous); drop(retired);
        Ok(())
    }
    fn clear(&self, guard: Option<(&MixProvider, &str)>) -> Result<bool, String> {
        let mut data = self.data.lock().map_err(|_| "Track mixer unavailable")?;
        if let Some((provider, session)) = guard {
            if !data.as_ref().is_some_and(|mix| &mix.provider == provider && matches!(&mix.samples, MixSamples::Stream(stream) if stream.session == session)) { return Ok(false); }
        }
        self.active.store(false, Ordering::Release);
        let old = data.take(); drop(data); drop(old); Ok(true)
    }
}

enum CachePath { Complete, Chunk(String, usize) }
fn cache_identity(relative: &str) -> Result<CachePath, String> {
    let parts: Vec<_> = relative.split('/').collect();
    let ["output", CACHE_LAYOUT, session, file] = parts.as_slice() else { return Err("Invalid track mix cache path".into()); };
    if uuid::Uuid::parse_str(session).map(|id| id.hyphenated().to_string()).as_deref() != Ok(*session) { return Err("Invalid track mix session".into()); }
    if *file == "mix.pcm" { return Ok(CachePath::Complete); }
    let number = file.strip_suffix(".pcm").ok_or("Invalid mix chunk")?;
    let index = number.parse::<usize>().map_err(|_| "Invalid mix chunk index")?;
    if index.to_string() != number || index > 1_000_000 { return Err("Invalid mix chunk index".into()); }
    Ok(CachePath::Chunk(session.to_string(), index))
}

fn read_samples(root: &Path, relative: &str, layout: &Layout, maximum: usize) -> Result<Vec<u8>, String> {
    let scope = TaskFiles::read_scope(root.to_path_buf()).map_err(|_| "Track mix cache unavailable")?;
    let path = root.join(relative);
    let size = scope.metadata(&path).map_err(|_| "Track mix cache unavailable")?.len();
    let size = usize::try_from(size).map_err(|_| "Invalid mix cache length")?;
    if !layout.valid_length(size, maximum) { return Err("Invalid mix PCM cache length".into()); }
    let mut samples = Vec::with_capacity(size);
    scope.open(&path).map_err(|_| "Track mix cache unavailable")?.take(size as u64 + 1).read_to_end(&mut samples).map_err(|_| "Unable to read mix cache")?;
    if samples.len() != size || !layout.valid_samples(&samples) { return Err("Invalid or changed mix PCM cache".into()); }
    Ok(samples)
}

pub(super) fn handle(backend: &AudioBackend, method: &str, params: Value) -> Result<Value, String> {
    let source = backend.current_source.as_deref();
    let mixer = &backend.track_mix;
    let mut cleared = None;
    match method {
        "audio.trackMix.load" => {
            let source = source.filter(|s| params["source"].as_str() == Some(*s)).ok_or("The current local track changed")?;
            let root: PathBuf = serde_json::from_value(params["root"].clone()).map_err(|_| "Invalid track mix cache location")?;
            let cache = params["cache"].as_str().ok_or("Missing track mix cache")?;
            let provider = MixProvider::from_params(&params)?;
            let layout = Layout::parse(&params["tracks"], &params["format"])?;
            let append_only = params["appendOnly"].as_bool().unwrap_or(false);
            let bypass = params["bypass"].as_bool().unwrap_or(false);
            match cache_identity(cache)? {
                CachePath::Chunk(session, index) => {
                    let samples = read_samples(&root, cache, &layout, layout.chunk_bytes())?;
                    mixer.insert_stream(source, provider, layout, session, index, samples, append_only, bypass)?;
                }
                CachePath::Complete => {
                    if append_only { return Err("Append requires a live mix stream".into()); }
                    let samples = read_samples(&root, cache, &layout, MAX_CACHE_BYTES)?;
                    let old = mixer.data.lock().map_err(|_| "Track mixer unavailable")?.replace(Mix::new(source, provider, layout, MixSamples::Complete(samples), bypass));
                    mixer.active.store(true, Ordering::Release); drop(old);
                }
            }
        }
        "audio.trackMix.gains" => {
            let mut data = mixer.data.lock().map_err(|_| "Track mixer unavailable")?;
            let mix = data.as_mut().filter(|mix| Some(mix.source.as_str()) == source && params["source"] == mix.source).ok_or("The current local track changed")?;
            mix.set_gains(&params)?;
        }
        "audio.trackMix.clear" => {
            cleared = Some(if let Some(session) = params["streamSession"].as_str() {
                let provider = MixProvider::from_params(&params)?; mixer.clear(Some((&provider, session)))?
            } else { mixer.clear(None)? });
        }
        "audio.trackMix.state" => {},
        _ => return Err("Unknown track mixer operation".into()),
    }
    let data = mixer.data.lock().map_err(|_| "Track mixer unavailable")?;
    let mix = data.as_ref().filter(|mix| Some(mix.source.as_str()) == source);
    let stream = mix.and_then(|mix| match &mix.samples { MixSamples::Stream(stream) => Some((stream,&mix.layout)), _ => None });
    let segments: Vec<_> = stream.map_or_else(Vec::new, |(stream,layout)| stream.chunks.iter().map(|chunk| json!({"index":chunk.index,"frames":chunk.samples.len()/layout.frame_bytes()})).collect());
    let gains: serde_json::Map<String,Value> = mix.map_or_else(Default::default, |mix| mix.layout.tracks.iter().zip(&mix.gains).map(|(track,gain)|(track.id.clone(),json!(gain))).collect());
    Ok(json!({
        "source":source, "provider":mix.map(|mix| &mix.provider.plugin), "tracks":mix.map_or(&[][..], |mix| mix.layout.tracks.as_slice()),
        "format":mix.map(|mix| &mix.layout.format), "status":if mix.is_some(){"ready"}else{"original"},
        "gains":gains, "bypass":mix.is_none_or(|mix| mix.bypass), "mixProtocol":1, "supportsStreaming":true,
        "streamChunkSeconds":CHUNK_SECONDS,"streamSession":stream.map(|(stream,_)| &stream.session),"segments":segments,"cleared":cleared,
    }))
}

pub(super) struct MixFrame { mixer: Arc<Mixer>, source: String, position_seconds: f64, step_seconds: f64, fade: f32 }
impl MixFrame {
    pub(super) fn new(mixer: Arc<Mixer>, source: String, rate: f32) -> Self {
        Self { mixer, source, position_seconds:0., step_seconds:1./f64::from(rate), fade:0. }
    }
    pub(super) fn seek(&mut self, position: Duration) { self.position_seconds=position.as_secs_f64(); self.fade=0.; }
    pub(super) fn apply(&mut self, output: &mut [f32]) {
        let seconds = self.position_seconds; self.position_seconds += self.step_seconds;
        if !self.mixer.active.load(Ordering::Acquire) { self.fade=0.; return; }
        let Ok(data) = self.mixer.data.try_lock() else { return; };
        let Some(mix) = data.as_ref().filter(|mix| mix.source==self.source && !mix.bypass) else { self.fade=0.; return; };
        let position = seconds * f64::from(mix.layout.format.sample_rate);
        let index=position.floor() as usize;
        let Some(frame)=mix.samples.frame(&mix.layout,index) else { self.fade=0.; return; };
        let next=mix.samples.frame(&mix.layout,index.saturating_add(1)).unwrap_or(frame);
        let fractional=position.fract() as f32;
        let mixed=|channel| mix.gains.iter().enumerate().map(|(track,gain)| {
            let a=mix.layout.sample(frame,track,channel);let b=mix.layout.sample(next,track,channel);
            (a+(b-a)*fractional)*gain
        }).sum::<f32>();
        let alpha=if matches!(&mix.samples,MixSamples::Stream(_)) {
            self.fade=(self.fade+self.step_seconds as f32*20.).min(1.); self.fade.min(mix.samples.stream_edge(&mix.layout,index))
        } else { 1. };
        let left=mixed(0);let right=mixed(1);
        let blend=|a:f32,b:f32|(a*(1.-alpha)+b*alpha).clamp(-1.,1.);
        match output {
            [mono]=>*mono=blend(*mono,(left+right)*0.5),
            [a,b,rest @ ..]=>{*a=blend(*a,left);*b=blend(*b,right);for sample in rest{*sample*=1.-alpha;}},
            []=>{},
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn provider(id:&str)->MixProvider { MixProvider{plugin:id.into(),instance:format!("instance-{id}")} }
    fn layout(count:usize,channels:usize,rate:u32,format:&str)->Layout {
        let tracks:Vec<_>=(0..count).map(|i|json!({"id":format!("custom-{i}"),"name":format!("Custom {i}")})).collect();
        Layout::parse(&json!(tracks),&json!({"channels":channels,"sampleRate":rate,"sampleFormat":format})).unwrap()
    }
    #[test]
    fn arbitrary_two_track_mono_mix_all_unit_gains_and_bypass() {
        let mixer=Arc::new(Mixer::default());let layout=layout(2,1,48000,"f32le");
        let sample:[f32;2]=[0.25,0.125];let bytes=sample.into_iter().flat_map(f32::to_le_bytes).collect::<Vec<_>>().repeat(4);
        *mixer.data.lock().unwrap()=Some(Mix::new("fixture",provider("org.example.duet"),layout,MixSamples::Complete(bytes),false));mixer.active.store(true,Ordering::Release);
        let mut render=MixFrame::new(mixer.clone(),"fixture".into(),44100.);
        let mut out=[0.,0.];render.apply(&mut out);assert_eq!(out,[0.375,0.375]); // unit gains mix, not bypass
        {let mut data=mixer.data.lock().unwrap();let mix=data.as_mut().unwrap();mix.set_gains(&json!({"gains":{"custom-0":0}})).unwrap();assert!(mix.set_gains(&json!({"gains":{"vocals":0}})).is_err());}
        render.seek(Duration::ZERO);render.apply(&mut out);assert_eq!(out,[0.125,0.125]);
        mixer.data.lock().unwrap().as_mut().unwrap().set_gains(&json!({"gains":{},"bypass":true})).unwrap();
        render.seek(Duration::ZERO);let mut original=[0.1,-0.1];render.apply(&mut original);assert_eq!(original,[0.1,-0.1]);
    }
    #[test]
    fn stream_eight_tracks_seek_and_provider_isolation() {
        let mixer=Arc::new(Mixer::default());let layout=layout(8,2,44100,"s16le");let session="12345678-abcd-1234-abcd-123456789abc";
        let a=provider("org.example.first");let b=provider("org.example.other");
        let mut frame=vec![0;layout.frame_bytes()];frame[0..2].copy_from_slice(&8192i16.to_le_bytes());frame[2..4].copy_from_slice(&(-8192i16).to_le_bytes());
        mixer.insert_stream("fixture",a.clone(),layout.clone(),session.into(),3,frame.repeat(layout.chunk_frames()),false,false).unwrap();
        let mut render=MixFrame::new(mixer.clone(),"fixture".into(),44100.);let mut orig=[0.2,-0.2];render.apply(&mut orig);assert_eq!(orig,[0.2,-0.2]);
        render.seek(Duration::from_secs(12));for _ in 0..2300{render.apply(&mut [0.,0.]);}let mut output=[0.,0.];render.apply(&mut output);assert!((output[0]-0.25).abs()<1e-5);
        mixer.data.lock().unwrap().as_mut().unwrap().set_gains(&json!({"gains":{"custom-0":0.5}})).unwrap();
        mixer.insert_stream("fixture",a.clone(),layout.clone(),session.into(),4,frame.clone(),true,false).unwrap();assert_eq!(mixer.data.lock().unwrap().as_ref().unwrap().gains[0],0.5);
        assert!(mixer.insert_stream("fixture",b.clone(),layout.clone(),session.into(),4,frame.clone(),true,false).is_err());
        assert!(!mixer.clear(Some((&b,session))).unwrap());mixer.insert_stream("fixture",b.clone(),layout.clone(),session.into(),4,frame.clone(),false,false).unwrap();
        assert!(!mixer.clear(Some((&a,session))).unwrap());assert!(mixer.clear(None).unwrap());
        let mut cache=StreamCache::new(session.into());cache.insert(0,vec![0;16],32);cache.insert(1,vec![0;16],32);cache.insert(2,vec![0;20],32);assert_eq!(cache.bytes,20);assert!(cache.chunk(0).is_none());assert!(cache.chunk(1).is_none());assert!(cache.chunk(2).is_some());
        assert!(cache_identity(&format!("output/track-mix-v1/{session}/3.pcm")).is_ok());assert!(cache_identity("output/stream-v1/old/0.i16").is_err());
    }
}
