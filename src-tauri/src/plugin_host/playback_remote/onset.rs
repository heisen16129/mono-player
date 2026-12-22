use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

static NEXT_ID: AtomicU64 = AtomicU64::new(1);
const HOLD: Duration = Duration::from_millis(120);
const MIN_INTERVAL: Duration = Duration::from_millis(150);

#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Onset {
    id: u64,
    position_seconds: f64,
    strength: f64,
}

#[derive(Default)]
pub(in crate::plugin_host::playback_remote) struct OnsetDetector {
    previous: Vec<f64>,
    average_flux: f64,
    last_frame: Option<(Instant, f64)>,
    recent: Option<(Instant, Onset)>,
}

impl OnsetDetector {
    pub(super) fn update(&mut self, levels: &[f64], position: f64, now: Instant) -> Option<Onset> {
        if self.last_frame.is_some_and(|(time, previous)| {
            let elapsed = now.duration_since(time).as_secs_f64();
            elapsed > 0.4 || position < previous - 0.12 || position - previous > elapsed * 3.0 + 0.25
        }) || self.previous.len() != levels.len() {
            *self = Self::default();
        }
        self.last_frame = Some((now, position));
        if self.previous.is_empty() {
            self.previous.extend_from_slice(levels);
            return None;
        }
        let flux = levels.iter().zip(&self.previous)
            .map(|(next, old)| (next - old).max(0.0))
            .sum::<f64>() / levels.len().max(1) as f64;
        self.previous.copy_from_slice(levels);
        let threshold = (self.average_flux * 2.0).max(0.003);
        self.average_flux = 0.9 * self.average_flux + 0.1 * flux;
        if flux > threshold && self.recent.is_none_or(|(time, _)| now.duration_since(time) >= MIN_INTERVAL) {
            self.recent = Some((now, Onset {
                id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
                position_seconds: position.max(0.0),
                strength: (flux * 25.0).clamp(0.0, 1.0),
            }));
        }
        self.recent.filter(|(time, _)| now.duration_since(*time) < HOLD).map(|(_, onset)| onset)
    }
}
