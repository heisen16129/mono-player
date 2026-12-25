//! Provider-defined, time-aligned multi-track PCM layout used by the audio worker.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

pub(crate) const CACHE_LAYOUT: &str = "track-mix-v1";
pub(crate) const CHUNK_SECONDS: usize = 4;
pub(crate) const MAX_TRACKS: usize = 16;
pub(crate) const MAX_CACHE_BYTES: usize = 128 * 1024 * 1024;
pub(crate) const MAX_CHUNKS: usize = 64;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Track {
    pub(crate) id: String,
    pub(crate) name: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum SampleFormat {
    #[serde(rename = "s16le")]
    I16,
    #[serde(rename = "f32le")]
    F32,
}
impl SampleFormat {
    fn bytes(self) -> usize { match self { Self::I16 => 2, Self::F32 => 4 } }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PcmFormat {
    pub(crate) sample_rate: u32,
    pub(crate) channels: usize,
    pub(crate) sample_format: SampleFormat,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Layout {
    pub(crate) tracks: Vec<Track>,
    pub(crate) format: PcmFormat,
}

impl Layout {
    pub(crate) fn parse(tracks: &Value, format: &Value) -> Result<Self, String> {
        let tracks: Vec<Track> = serde_json::from_value(tracks.clone()).map_err(|_| "Invalid mix track definitions")?;
        let format: PcmFormat = serde_json::from_value(format.clone()).map_err(|_| "Invalid mix PCM format")?;
        if tracks.is_empty() || tracks.len() > MAX_TRACKS { return Err("Mix supports 1–16 tracks".into()); }
        let mut ids = HashSet::new();
        for track in &tracks {
            if track.id.is_empty() || track.id.len() > 64 || !track.id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.')) ||
                track.name.trim().is_empty() || track.name.chars().count() > 80 || !ids.insert(&track.id) {
                return Err("Mix track IDs must be unique and track names must be valid".into());
            }
        }
        if !(8_000..=192_000).contains(&format.sample_rate) || !(1..=2).contains(&format.channels) { return Err("Mix requires 8–192 kHz mono or stereo PCM".into()); }
        let layout = Self { tracks, format };
        if layout.chunk_bytes() > MAX_CACHE_BYTES { return Err("Mix chunk exceeds memory limit".into()); }
        Ok(layout)
    }
    pub(crate) fn frame_bytes(&self) -> usize { self.tracks.len() * self.format.channels * self.format.sample_format.bytes() }
    pub(crate) fn chunk_frames(&self) -> usize { self.format.sample_rate as usize * CHUNK_SECONDS }
    pub(crate) fn chunk_bytes(&self) -> usize { self.chunk_frames() * self.frame_bytes() }
    pub(crate) fn valid_length(&self, size: usize, maximum: usize) -> bool { size > 0 && size <= maximum && size % self.frame_bytes() == 0 }
    pub(crate) fn valid_samples(&self, samples: &[u8]) -> bool {
        match self.format.sample_format {
            SampleFormat::I16 => true,
            SampleFormat::F32 => samples.chunks_exact(4).all(|v| {
                let value = f32::from_le_bytes([v[0], v[1], v[2], v[3]]);
                value.is_finite() && value.abs() <= 32.
            }),
        }
    }
    pub(crate) fn sample(&self, frame: &[u8], track: usize, channel: usize) -> f32 {
        let offset = (track * self.format.channels + channel.min(self.format.channels - 1)) * self.format.sample_format.bytes();
        match self.format.sample_format {
            SampleFormat::I16 => f32::from(i16::from_le_bytes([frame[offset], frame[offset+1]])) / 32768.,
            SampleFormat::F32 => f32::from_le_bytes([frame[offset], frame[offset+1], frame[offset+2], frame[offset+3]]),
        }
    }
    pub(crate) fn default_gains(&self) -> Vec<f32> { vec![1.; self.tracks.len()] }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn dynamic_layout_and_contract() {
        let tracks = json!([{"id":"voice","name":"Voice"},{"id":"bed","name":"Bed"}]);
        let pcm = json!({"sampleRate":48000,"channels":1,"sampleFormat":"f32le"});
        let layout = Layout::parse(&tracks, &pcm).unwrap();
        assert_eq!(layout.frame_bytes(),8); assert_eq!(layout.chunk_frames(),192000);
        assert!(layout.valid_length(16,MAX_CACHE_BYTES)); assert!(!layout.valid_length(15,MAX_CACHE_BYTES));
        assert!(Layout::parse(&json!([tracks[0],tracks[0]]),&pcm).is_err());
        assert!(Layout::parse(&tracks,&json!({"sampleRate":0,"channels":2,"sampleFormat":"f32le"})).is_err());
        assert!(!layout.valid_samples(&f32::NAN.to_le_bytes()));
        let contract: Value = serde_json::from_slice(include_bytes!("../../../packages/plugin-contracts/src/audio-effects-host-remote.json")).unwrap();
        assert!(contract["methods"].get("loadStemMix").is_none());
        assert_eq!(contract["methods"]["loadMix"]["input"]["properties"]["tracks"]["maxItems"],MAX_TRACKS);
    }
}
