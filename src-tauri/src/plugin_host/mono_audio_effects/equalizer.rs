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
    effects: super::audio_effects::Effects, enabled: bool, chain: super::audio_effects::Chain,
}
impl Processor {
    pub fn reset(&mut self) { self.states.fill([[0.;2];10]); self.channel=0; self.chain.reset(); }
    pub fn frame(&mut self, frame: &mut [f32]) { for sample in frame.iter_mut() {*sample=self.process(*sample);} self.chain.frame(frame,self.effects,self.enabled); }
    pub fn new(rate: f32, channels: u16) -> Self {
        Self { rate: rate as f64, channels: channels as usize, channel:0, frames:0, gains:[0.;10], coefficients:[[1.,0.,0.,0.,0.];10], states:vec![[[0.;2];10];channels as usize], headroom:1., effects:Default::default(), enabled:false, chain:super::audio_effects::Chain::new(rate as f64,channels as usize) }
    }
    pub fn process(&mut self, sample: f32) -> f32 {
        if self.channel == 0 && self.frames % 256 == 0 {
            if let Ok(settings) = SETTINGS.get_or_init(Default::default).try_lock() {
                self.effects=settings.effects; self.enabled=settings.enabled;
                let target = if settings.enabled {settings.gains} else {[0.;10]};
                for i in 0..10 {
                    self.gains[i] += (target[i]-self.gains[i]).clamp(-0.25,0.25);
                    self.coefficients[i] = peaking(self.rate,FREQUENCIES[i],self.gains[i]);
                }
                // Conservative headroom for overlapping boosted bands.
                let boost:f64=self.gains.iter().filter(|v|**v>0.).sum();
                self.headroom=10f64.powf(-boost/20.);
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
}
fn peaking(rate:f64, frequency:f64, gain:f64)->[f64;5] {
    let w=2.*std::f64::consts::PI*frequency.min(rate*0.475)/rate;
    let a=10f64.powf(gain/40.);
    let alpha=w.sin()/2.;
    let a0=1.+alpha/a;
    [(1.+alpha*a)/a0, -2.*w.cos()/a0, (1.-alpha*a)/a0, -2.*w.cos()/a0, (1.-alpha/a)/a0]
}





























