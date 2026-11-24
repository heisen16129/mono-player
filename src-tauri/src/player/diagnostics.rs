use std::time::Instant;
/// Stage diagnostics only: never include source URLs, headers or configuration.
pub(crate) struct PlaybackTrace { id:String, started:Instant, previous:Instant, phase:&'static str, finished:bool }
impl PlaybackTrace {
    pub(crate) fn new(id:&str,phase:&'static str)->Self {
        eprintln!("[playback] trace={id} phase={phase} elapsed_ms=0");
        Self{id:id.into(),started:Instant::now(),previous:Instant::now(),phase,finished:false}
    }
    pub(crate) fn step(&mut self,phase:&'static str) {
        eprintln!("[playback] trace={} phase={} completed_ms={} elapsed_ms={}",self.id,self.phase,self.previous.elapsed().as_millis(),self.started.elapsed().as_millis());
        self.phase=phase;self.previous=Instant::now();
        eprintln!("[playback] trace={} phase={phase} started",self.id);
    }
    pub(crate) fn finish(&mut self) {self.step("complete");self.finished=true;}
}
impl Drop for PlaybackTrace {
    fn drop(&mut self) {if !self.finished{eprintln!("[playback] trace={} phase={} interrupted elapsed_ms={} stage_ms={}",self.id,self.phase,self.started.elapsed().as_millis(),self.previous.elapsed().as_millis());}}
}
