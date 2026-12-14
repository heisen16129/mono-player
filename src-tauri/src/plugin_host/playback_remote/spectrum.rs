use serde_json::{json, Value};

pub(super) struct Spectrum {
    bin_hz: f64,
    levels: Vec<f64>,
}

impl Spectrum {
    pub(super) fn analyze(samples: &[f32], sample_rate: u32) -> Option<Self> {
        if samples.len() < 2 || sample_rate == 0 { return None; }
        let size = 1 << samples.len().ilog2();
        let mut real = vec![0.0; size];
        let mut imag = vec![0.0; size];
        for (i, sample) in samples[..size].iter().enumerate() {
            let reversed = i.reverse_bits() >> (usize::BITS - size.ilog2());
            let window = 0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / size as f64).cos();
            real[reversed] = f64::from(*sample) * window;
        }
        let mut width = 2;
        while width <= size {
            let half = width / 2;
            for offset in 0..half {
                let (sin, cos) = (-std::f64::consts::TAU * offset as f64 / width as f64).sin_cos();
                for left in (offset..size).step_by(width) {
                    let right = left + half;
                    let re = real[right] * cos - imag[right] * sin;
                    let im = real[right] * sin + imag[right] * cos;
                    real[right] = real[left] - re;
                    imag[right] = imag[left] - im;
                    real[left] += re;
                    imag[left] += im;
                }
            }
            width *= 2;
        }
        Some(Self {
            bin_hz: f64::from(sample_rate) / size as f64,
            levels: (0..size / 2).map(|i| (4.0 * real[i].hypot(imag[i]) / size as f64).min(1.0)).collect(),
        })
    }

    pub(super) fn onset_levels(&self) -> &[f64] {
        let end = ((4000.0 / self.bin_hz) as usize).min(self.levels.len());
        &self.levels[..end]
    }

    pub(super) fn bands(&self, band_count: u16) -> Value {
        let count = usize::from(band_count);
        let bins = self.levels.len();
        let edge = |i: usize| if bins >= count {
            i + ((bins - count) as f64 * (i as f64 / count as f64).powi(3)) as usize
        } else {
            bins * i / count
        };
        Value::Array((0..count).map(|i| {
            let (first, end) = (edge(i), edge(i + 1));
            let level = self.levels[first..end].iter().copied().fold(0.0_f64, f64::max);
            json!({ "lowHz": first as f64 * self.bin_hz, "highHz": end as f64 * self.bin_hz, "level": level })
        }).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_one_analysis_at_multiple_resolutions_and_retains_tone() {
        let samples: Vec<_> = (0..2048).map(|i| (std::f32::consts::TAU * 1000.0 * i as f32 / 48000.0).sin()).collect();
        let spectrum = Spectrum::analyze(&samples, 48000).unwrap();
        for count in [5, 96, 128] {
            let bands = spectrum.bands(count);
            let bands = bands.as_array().unwrap();
            assert_eq!(bands.len(), usize::from(count));
            let peak = bands.iter().max_by(|a, b| a["level"].as_f64().unwrap().total_cmp(&b["level"].as_f64().unwrap())).unwrap();
            assert!(peak["lowHz"].as_f64().unwrap() <= 1008.0);
            assert!(peak["highHz"].as_f64().unwrap() >= 992.0);
        }
    }
}
