use std::sync::{Mutex, OnceLock};
use serde::{Deserialize, Serialize};

const FREQUENCIES: [f64; 10] = [31.,62.,125.,250.,500.,1000.,2000.,4000.,8000.,16000.];
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Settings { pub enabled: bool, pub gains: [f64; 10], #[serde(default)] pub effects: super::audio_effects::Effects, #[serde(default)] pub mode: Option<String> }
static SETTINGS: OnceLock<Mutex<Settings>> = OnceLock::new();
pub(crate) fn configure(settings: Settings) -> Result<(), String> {
    settings.effects.validate()?;
    if settings.gains.iter().any(|gain| !gain.is_finite() || gain.abs() > 12.) { return Err("EQ gains must be within -12 to +12 dB".into()); }
    *SETTINGS.get_or_init(Default::default).lock().map_err(|_| "EQ unavailable")? = settings;
    Ok(())
}
pub(crate) struct Processor {
    rate: f64, channels: usize, channel: usize, frames: usize,
    gains: [f64;10], coefficients: [[f64;5];10], states: Vec<[[f64;2];10]>, headroom: f64,
    effects: super::audio_effects::Effects, enabled: bool, melune: bool, chain: super::audio_effects::Chain,
}
impl Processor {
    pub fn reset(&mut self) { self.states.fill([[0.;2];10]); self.channel=0; self.chain.reset(); }
    pub fn frame(&mut self, frame: &mut [f32]) { for sample in frame.iter_mut() {*sample=self.process(*sample);} self.chain.frame(frame,self.effects,self.enabled); }
    pub fn new(rate: f32, channels: u16) -> Self {
        Self { rate: rate as f64, channels: channels as usize, channel:0, frames:0, gains:[0.;10], coefficients:[[1.,0.,0.,0.,0.];10], states:vec![[[0.;2];10];channels as usize], headroom:1., effects:Default::default(), enabled:false, melune:false, chain:super::audio_effects::Chain::new(rate as f64,channels as usize) }
    }
    pub fn process(&mut self, sample: f32) -> f32 {
        if self.channel == 0 && self.frames % 256 == 0 {
            let update = SETTINGS.get_or_init(Default::default).try_lock().ok().map(|settings| {
                let target = if settings.enabled {settings.gains} else {[0.;10]};
                (target, settings.enabled, settings.effects, is_melune_preset(settings.mode.as_deref()))
            });
            if let Some((target, enabled, effects, melune)) = update {
                self.effects = effects;
                self.enabled = enabled;
                self.update_bands(target, melune);
            }
        }
        let mut value=sample as f64*self.headroom;
        for i in 0..10 {
            let [b0,b1,b2,a1,a2]=self.coefficients[i];
            let state=&mut self.states[self.channel][i];
            let output=b0*value+state[0];
            state[0]=b1*value-a1*output+state[1];
            state[1]=b2*value-a2*output;
            value=output;
        }
        self.channel+=1;
        if self.channel==self.channels {self.channel=0;self.frames=self.frames.wrapping_add(1);}
        value as f32
    }

    fn update_bands(&mut self, target: [f64; 10], melune: bool) {
        if self.gains == target && self.melune == melune { return; }
        self.melune = melune;
        for (i, frequency) in FREQUENCIES.into_iter().enumerate() {
            self.gains[i] += (target[i] - self.gains[i]).clamp(-0.25, 0.25);
            self.coefficients[i] = peaking(self.rate, frequency, self.gains[i], melune);
        }
        self.headroom = if melune {
            if self.gains.iter().any(|gain| gain.abs() >= 0.05) {
                peak_response_headroom(self.rate, &self.coefficients)
            } else {
                1.
            }
        } else {
            let boost: f64 = self.gains.iter().copied().filter(|gain| *gain > 0.).sum();
            10f64.powf(-boost / 20.)
        };
    }
}

fn is_melune_preset(mode: Option<&str>) -> bool {
    matches!(mode, Some(
        "melune.pop" | "melune.rock" | "melune.classical" | "melune.jazz" | "melune.electronic"
        | "melune.metal" | "melune.folk" | "melune.night" | "melune.live"
    ))
}

fn peaking(rate:f64, frequency:f64, gain:f64, melune:bool)->[f64;5] {
    if melune && (gain.abs() < 0.01 || frequency >= rate * 0.48) {
        return [1., 0., 0., 0., 0.];
    }
    let (frequency, q) = if melune { (frequency, 1.41) } else { (frequency.min(rate * 0.475), 1.) };
    let w=std::f64::consts::TAU*frequency/rate;
    let a=10f64.powf(gain/40.);
    let alpha=w.sin()/(2.*q);
    let a0=1.+alpha/a;
    [(1.+alpha*a)/a0, -2.*w.cos()/a0, (1.-alpha*a)/a0, -2.*w.cos()/a0, (1.-alpha/a)/a0]
}

fn peak_response_headroom(rate: f64, coefficients: &[[f64; 5]; 10]) -> f64 {
    // Match the MELUNE desktop EQ's log-spaced peak estimate and safety margin.
    let ratio = ((rate * 0.47).max(4000.) / 20.).powf(1. / 511.);
    let mut frequency = 20.;
    let mut peak: f64 = 1.;
    for _ in 0..512 {
        let response = response_squared(rate, coefficients, frequency);
        peak = peak.max(response);
        frequency *= ratio;
    }
    (1. / (peak.sqrt() * 1.06)).clamp(0.12, 1.)
}

fn response_squared(rate: f64, coefficients: &[[f64; 5]; 10], frequency: f64) -> f64 {
    let (sin, cos) = (std::f64::consts::TAU * frequency / rate).sin_cos();
    coefficients.iter().map(|&[b0, b1, b2, a1, a2]| {
        // Rotate numerator and denominator by the same unit phasor to use one angle.
        let numerator = ((b0 + b2) * cos + b1).powi(2) + ((b0 - b2) * sin).powi(2);
        let denominator = ((1. + a2) * cos + a1).powi(2) + ((1. - a2) * sin).powi(2);
        numerator / denominator.max(1e-18)
    }).product()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn melune_presets_match_desktop_headroom_and_filter_width() {
        let mut eq = Processor::new(48_000., 2);
        let metal = [4., 4.1, 5.4, 4.7, 1.1, -2., -0.7, 0.8, 3.2, 4.];
        for _ in 0..24 {
            eq.update_bands(metal, is_melune_preset(Some("melune.metal")));
        }
        assert_eq!(eq.gains, metal);
        assert!((20. * eq.headroom.log10() + 7.69386).abs() < 0.001);

        let mut filters = [[1., 0., 0., 0., 0.]; 10];
        filters[5] = peaking(48_000., 1000., 6., true);
        assert!((10. * response_squared(48_000., &filters, 1000.).log10() - 6.).abs() < 0.001);
        let narrow = response_squared(48_000., &filters, 1500.);
        filters[5] = peaking(48_000., 1000., 6., false);
        assert!(narrow < response_squared(48_000., &filters, 1500.));
    }

    #[test]
    fn switching_to_a_mono_preset_restores_legacy_compensation() {
        let mut eq = Processor::new(48_000., 2);
        let pop = [3., 3., 2.3, 0.7, -1.4, -4., -4., -3.2, -1.2, 3.];
        for _ in 0..20 { eq.update_bands(pop, is_melune_preset(Some("melune.pop"))); }
        assert!((20. * eq.headroom.log10() + 4.47683).abs() < 0.001);
        eq.update_bands(pop, is_melune_preset(Some("自定义 1")));
        assert!((20. * eq.headroom.log10() + 12.).abs() < 0.001);
        for _ in 0..20 { eq.update_bands([0.; 10], true); }
        assert_eq!(eq.headroom, 1.);
    }
}





























