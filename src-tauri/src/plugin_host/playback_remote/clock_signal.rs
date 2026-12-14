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

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn does_not_push_each_clock_sample_and_pushes_discontinuities() {
        let mut signal = ClockSignal::default();
        let start = Instant::now();
        let mut value = json!({"currentPath":"a","position":0.0,"duration":90.0,"isPlaying":true,"speed":1.0});
        assert!(signal.observe(&value, start, false).is_some());
        for i in 1..=20 {
            value["position"] = json!(i as f64 * 0.25);
            assert!(signal.observe(&value, start + Duration::from_millis(i * 250), false).is_none());
        }
        let now = start + Duration::from_secs(5);
        value["position"] = json!(5.05);
        assert!(signal.observe(&value, now, true).is_some());
        value["isPlaying"] = json!(false);
        assert!(signal.observe(&value, now, false).is_some());
        value["speed"] = json!(1.5);
        assert!(signal.observe(&value, now, false).is_some());
        value["currentPath"] = json!("b");
        assert!(signal.observe(&value, now, false).is_some());
    }
}
