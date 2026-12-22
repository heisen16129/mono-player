use super::{AudioBackend, Value, json};
use crate::plugin_host::storage_files::TaskFiles;
use std::{
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}},
    time::Duration,
};

const TRACKS: [&str; 4] = ["drums", "bass", "other", "vocals"];
const FRAME_BYTES: usize = 16;
const RATE: f64 = 44100.0;
const MAX_BYTES: u64 = 270 * 44100 * FRAME_BYTES as u64;

struct Mix {
    source: String,
    samples: Vec<u8>,
    gains: [f32; 4],
}

#[derive(Default)]
pub(super) struct Mixer {
    active: AtomicBool,
    data: Mutex<Option<Mix>>,
}

impl Mixer {
    fn clear(&self) -> Result<(), String> {
        self.active.store(false, Ordering::Release);
        *self.data.lock().map_err(|_| "Stem mixer unavailable")? = None;
        Ok(())
    }
}

fn load_cache(root: &Path, relative: &str) -> Result<Vec<u8>, String> {
    let parts: Vec<_> = relative.split('/').collect();
    let ["output", "mix-v1", key, id, "mix.i16"] = parts.as_slice() else {
        return Err("Invalid stem cache path".into());
    };
    if key.len() != 64 || !key.bytes().all(|byte| byte.is_ascii_hexdigit())
        || uuid::Uuid::parse_str(id).map(|value| value.hyphenated().to_string()).as_deref() != Ok(*id)
    {
        return Err("Invalid stem cache identity".into());
    }
    let scope = TaskFiles::read_scope(root.to_path_buf()).map_err(|_| "Stem cache unavailable")?;
    let path = root.join(relative);
    let size = scope.metadata(&path).map_err(|_| "Stem cache unavailable")?.len();
    if size == 0 || size > MAX_BYTES || size % FRAME_BYTES as u64 != 0 {
        return Err("Invalid stem cache length".into());
    }
    let mut samples = Vec::with_capacity(size as usize);
    scope.open(&path).map_err(|_| "Stem cache unavailable")?
        .take(size + 1).read_to_end(&mut samples).map_err(|_| "Unable to read stem cache")?;
    if samples.len() as u64 != size {
        return Err("Stem cache changed while reading".into());
    }
    Ok(samples)
}

pub(super) fn handle(backend: &AudioBackend, method: &str, params: Value) -> Result<Value, String> {
    let source = backend.current_source.as_deref().filter(|source| Path::new(source).is_absolute());
    let mixer = &backend.stem_mix;
    match method {
        "audio.stemMix.load" => {
            let source = source.filter(|source| params["source"].as_str() == Some(*source))
                .ok_or("The current local track changed")?;
            let root: PathBuf = serde_json::from_value(params["root"].clone()).map_err(|_| "Invalid stem cache location")?;
            let cache = params["cache"].as_str().ok_or("Missing stem cache")?;
            let samples = load_cache(&root, cache)?;
            *mixer.data.lock().map_err(|_| "Stem mixer unavailable")? = Some(Mix {
                source: source.to_owned(), samples, gains: [1.; 4],
            });
            mixer.active.store(true, Ordering::Release);
        }
        "audio.stemMix.gains" => {
            let mut data = mixer.data.lock().map_err(|_| "Stem mixer unavailable")?;
            let mix = data.as_mut().filter(|mix| Some(mix.source.as_str()) == source && params["source"] == mix.source)
                .ok_or("The current local track changed")?;
            let gains = params["gains"].as_object().ok_or("Invalid stem gains")?;
            let mut next = mix.gains;
            for (name, gain) in gains {
                let index = TRACKS.iter().position(|track| track == name).ok_or("Unknown stem track")?;
                next[index] = gain.as_f64().filter(|value| (0.0..=2.0).contains(value)).ok_or("Invalid stem gain")? as f32;
            }
            mix.gains = next;
        }
        "audio.stemMix.clear" => mixer.clear()?,
        "audio.stemMix.state" => {},
        _ => return Err("Unknown stem mixer operation".into()),
    }
    let data = mixer.data.lock().map_err(|_| "Stem mixer unavailable")?;
    let mix = data.as_ref().filter(|mix| Some(mix.source.as_str()) == source);
    Ok(json!({
        "source": source, "provider": "org.mono.stem-separation", "tracks": TRACKS,
        "status": if mix.is_some() { "ready" } else { "original" },
        "gains": mix.map_or([1.; 4], |mix| mix.gains),
    }))
}

pub(super) struct StemFrame {
    mixer: Arc<Mixer>,
    source: String,
    position: f64,
    step: f64,
}

impl StemFrame {
    pub(super) fn new(mixer: Arc<Mixer>, source: String, rate: f32) -> Self {
        Self { mixer, source, position: 0., step: RATE / f64::from(rate) }
    }

    pub(super) fn seek(&mut self, position: Duration) {
        self.position = position.as_secs_f64() * RATE;
    }

    pub(super) fn apply(&mut self, output: &mut [f32]) {
        let position = self.position;
        self.position += self.step;
        if !self.mixer.active.load(Ordering::Acquire) { return; }
        let Ok(data) = self.mixer.data.try_lock() else { return; };
        let Some(mix) = data.as_ref().filter(|mix| mix.source == self.source && mix.gains != [1.; 4]) else { return; };
        let index = position.floor() as usize;
        let frames = mix.samples.len() / FRAME_BYTES;
        if index >= frames { return; }
        let next = (index + 1).min(frames - 1);
        let blend = position.fract() as f32;
        let sample = |frame: usize, track: usize, channel: usize| {
            let offset = frame * FRAME_BYTES + track * 4 + channel * 2;
            f32::from(i16::from_le_bytes([mix.samples[offset], mix.samples[offset + 1]])) / 16383.5
        };
        let channel_mix = |channel| {
            mix.gains.iter().enumerate().map(|(track, gain)| {
                let a = sample(index, track, channel);
                let b = sample(next, track, channel);
                (a + (b - a) * blend) * gain
            }).sum::<f32>()
        };
        let left = channel_mix(0);
        let right = channel_mix(1);
        match output {
            [mono] => *mono = ((left + right) * 0.5).clamp(-1., 1.),
            [a, b, rest @ ..] => {
                *a = left.clamp(-1., 1.);
                *b = right.clamp(-1., 1.);
                rest.fill(0.);
            }
            [] => {},
        }
    }
}
