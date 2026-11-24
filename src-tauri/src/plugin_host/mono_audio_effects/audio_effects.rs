use serde::{Deserialize,Serialize};
#[derive(Clone,Copy,Deserialize,Serialize)]
#[serde(default,deny_unknown_fields)]
pub(crate) struct Effects { pub highpass:f64,pub lowpass:f64,pub drive:f64,pub crush:f64,pub wow:f64,pub noise:f64,pub width:f64,pub space:f64,pub punch:f64 }
impl Default for Effects {fn default()->Self{Self{highpass:20.,lowpass:20000.,drive:0.,crush:0.,wow:0.,noise:0.,width:1.,space:0.,punch:0.}}}
impl Effects {
 pub fn validate(&self)->Result<(),String>{
  for (value,min,max) in [(self.highpass,20.,2000.),(self.lowpass,500.,20000.),(self.drive,0.,1.),(self.crush,0.,1.),(self.wow,0.,1.),(self.noise,0.,1.),(self.width,0.,2.),(self.space,0.,1.),(self.punch,0.,1.)]{if !value.is_finite()||value<min||value>max{return Err("Invalid audio effect parameter".into());}}Ok(())
 }
}























pub(crate) struct Chain {rate:f64, channels:usize, low:Vec<f64>, high:Vec<f64>, delay:Vec<Vec<f64>>, reverb:Vec<Vec<f64>>, index:usize, phase:f64, random:u32, envelope:f64, mix:f64}
impl Chain {
 pub fn new(rate:f64,channels:usize)->Self{Self{rate,channels,low:vec![0.;channels],high:vec![0.;channels],delay:vec![vec![0.;(rate*0.05).ceil() as usize+2];channels],reverb:vec![vec![0.;(rate*0.137).ceil() as usize+1];channels],index:0,phase:0.,random:0x1234abcd,envelope:0.,mix:0.}}
 pub fn reset(&mut self){self.low.fill(0.);self.high.fill(0.);for line in self.delay.iter_mut().chain(self.reverb.iter_mut()){line.fill(0.);}self.index=0;self.envelope=0.;}
 pub fn frame(&mut self,frame:&mut [f32],effects:Effects,enabled:bool){
  let target=if enabled{1.}else{0.};self.mix+=(target-self.mix).clamp(-1./256.,1./256.);
  let effects=if enabled{effects}else{Effects::default()};
  let hp=1.-(-2.*std::f64::consts::PI*effects.highpass.min(self.rate*0.45)/self.rate).exp();
  let lp=1.-(-2.*std::f64::consts::PI*effects.lowpass.min(self.rate*0.45)/self.rate).exp();
  self.phase=(self.phase+2.*std::f64::consts::PI*0.6/self.rate)%(2.*std::f64::consts::PI);
  let peak=frame.iter().map(|x|x.abs() as f64).fold(0.,f64::max);
  self.envelope+=(peak-self.envelope)*if peak>self.envelope{0.02}else{0.0005};
  let compression=if self.envelope>0.25{(0.25+(self.envelope-0.25)*0.25)/self.envelope}else{1.};
  let (left,right)=if frame.len()==2{(frame[0] as f64,frame[1] as f64)}else{(0.,0.)};
  for (ch,sample) in frame.iter_mut().enumerate().take(self.channels){
   let dry=*sample as f64;
   let mut x=if self.channels==2{let mid=(left+right)*0.5;let side=(left-right)*0.5*effects.width; if ch==0{mid+side}else{mid-side}}else{dry};
   self.low[ch]+=hp*(x-self.low[ch]);if effects.highpass>20.{x-=self.low[ch];}
   self.high[ch]+=lp*(x-self.high[ch]);if effects.lowpass<20000.{x=self.high[ch];}
   if effects.drive>0.{let gain=1.+effects.drive*12.;let saturated=(x*gain).tanh()/gain.tanh();x=x*(1.-effects.drive)+saturated*effects.drive;}
   self.random^=self.random<<13;self.random^=self.random>>17;self.random^=self.random<<5;
   let noise=self.random as f64/u32::MAX as f64*2.-1.;
   if effects.crush>0.{let steps=2f64.powf(16.-effects.crush*12.);let quantized=(x*steps).round()/steps;x=x*(1.-effects.crush)+quantized*effects.crush;}
   x+=noise*effects.noise*0.012;
   let line=&mut self.delay[ch];let length=line.len();line[self.index%length]=x;
   if effects.wow>0.{let delay=self.rate*(0.008+0.004*self.phase.sin())*effects.wow;let position=(self.index%length) as f64-delay;let floor=position.floor();let a=(floor as i64).rem_euclid(length as i64) as usize;let b=(a+1)%length;x=line[a]+(line[b]-line[a])*(position-floor);}
   let reverb=&mut self.reverb[ch];let at=(self.index+ch*(self.rate*0.013) as usize)%reverb.len();let tail=reverb[at];reverb[at]=x+tail*0.55;x=x*(1.-effects.space*0.3)+tail*effects.space*0.4;
   x*=1.+(compression-1.)*effects.punch;
   *sample=(dry+(x-dry)*self.mix) as f32;
  }
  self.index=self.index.wrapping_add(1);
 }
}
