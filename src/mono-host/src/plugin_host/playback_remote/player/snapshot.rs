use serde::{Deserialize,Serialize};
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerSnapshot {
    #[serde(default)]
    pub current_path: Option<String>,
    pub position: f64,
    pub is_playing: bool,
    pub duration: Option<f64>,
    pub volume: f32,
    #[serde(default)]
    pub is_muted: bool,
    pub speed: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_frame: Option<AudioFrameSnapshot>,
    pub source_type: Option<String>,
    pub active_cache_path: Option<String>,
    #[serde(default, skip_serializing)]
    pub cache_write_revision: u64,
    pub is_buffering: bool,
    pub is_crossfading: bool,
    pub last_error: Option<String>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioFrameSnapshot {
    pub sequence: u64,
    pub sample_rate: u32,
    pub channels: u16,
    pub samples: Vec<f32>,
}

