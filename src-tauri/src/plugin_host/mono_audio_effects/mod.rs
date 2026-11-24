pub(crate) mod equalizer;
mod audio_effects;

use crate::workers::audio_extension::{self,AudioProcessor};
struct Mono(equalizer::Processor);
impl AudioProcessor for Mono{
    fn frame(&mut self,frame:&mut[f32]){self.0.frame(frame);}
    fn reset(&mut self){self.0.reset();}
}
pub(crate) fn assemble()->Result<(),String>{
    super::audio_effects_host::worker::register("mono.audio-effects",|rate,channels|Box::new(Mono(equalizer::Processor::new(rate,channels))))?;
    audio_extension::register_control(|method,payload|match method{
        "audio.extension.mono.settings"=>Some(serde_json::from_value(payload.clone()).map_err(|e|e.to_string()).and_then(equalizer::configure)),
        _=>None,
    });Ok(())
}
