use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Instant;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Sample {
    current_path: Option<String>,
    position: f64,
    duration: Option<f64>,
    is_playing: bool,
    speed: f64,
    #[serde(default)]
    is_buffering: bool,
}

/// Keep continuous samples on the existing internal state channel. External
/// clocks only need an anchor when the playback timeline actually changes.
#[derive(Default)]
pub(crate) struct ClockSignal(Option<(Instant, Sample)>);

impl ClockSignal {
    pub(crate) fn observe(&mut self, state: &Value, now: Instant, force: bool) -> Option<Value> {
        let next: Sample = serde_json::from_value(state.clone()).ok()?;
        let playing = next.is_playing && !next.is_buffering;
        if !force && self.0.as_ref().is_some_and(|(at, last)| {
            let was_playing = last.is_playing && !last.is_buffering;
            let elapsed = if was_playing { now.saturating_duration_since(*at).as_secs_f64() * last.speed } else { 0.0 };
            let predicted = (last.position + elapsed).min(last.duration.unwrap_or(f64::INFINITY));
            last.current_path == next.current_path && playing == was_playing
                && (last.speed - next.speed).abs() < 0.0001
                && last.duration == next.duration
                && (predicted - next.position).abs() <= 0.35
        }) {
            return None;
        }
        let signal = json!({
            "currentPath": next.current_path, "position": next.position,
            "duration": next.duration, "isPlaying": playing, "speed": next.speed
        });
        self.0 = Some((now, next));
        Some(signal)
    }
}
