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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_one_rise_repeats_its_id_and_resets_after_seek() {
        let mut detector = OnsetDetector::default();
        let now = Instant::now();
        assert!(detector.update(&[0.01; 8], 2.0, now).is_none());
        let onset = detector.update(&[0.2; 8], 2.04, now + Duration::from_millis(40)).unwrap();
        assert_eq!(onset.position_seconds, 2.04);
        let repeat = detector.update(&[0.3; 8], 2.08, now + Duration::from_millis(80)).unwrap();
        assert_eq!(repeat.id, onset.id);
        assert!(detector.update(&[0.3; 8], 2.17, now + Duration::from_millis(170)).is_none());
        assert!(detector.update(&[0.8; 8], 20.0, now + Duration::from_millis(200)).is_none());
    }
}
