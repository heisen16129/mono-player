//! Player extension point. Concrete algorithms are supplied by the audio host plugin.
use std::sync::{Mutex, OnceLock, atomic::{AtomicU64, Ordering}};

type Control = fn(&str, &serde_json::Value) -> Option<Result<(), String>>;
static CONTROLS: OnceLock<Mutex<Vec<Control>>> = OnceLock::new();
pub(crate) fn register_control(control: Control) { CONTROLS.get_or_init(Default::default).lock().expect("compiled audio control registry").push(control); }
pub(crate) fn control(method:&str, payload:&serde_json::Value)->Option<Result<(),String>> {
    CONTROLS.get()?.lock().ok()?.iter().find_map(|control|control(method,payload))
}
pub(crate) trait AudioProcessor: Send {
    fn frame(&mut self, frame: &mut [f32]);
    fn reset(&mut self);
}
pub(crate) type Factory = fn(f32,u16)->Box<dyn AudioProcessor>;
static FACTORY: OnceLock<Mutex<Option<Factory>>> = OnceLock::new();
static GENERATION: AtomicU64 = AtomicU64::new(1);
pub(crate) fn attach(factory: Option<Factory>) -> Result<(), String> {
    *FACTORY.get_or_init(Default::default).lock().map_err(|_|"Audio extension unavailable")? = factory;
    GENERATION.fetch_add(1, Ordering::Release);
    Ok(())
}
pub(crate) struct Endpoint {
    rate: f32, channels: u16, generation: u64, processor: Option<Box<dyn AudioProcessor>>,
}
impl Endpoint {
    pub(crate) fn new(rate:f32, channels:u16)->Self {Self{rate,channels,generation:0,processor:None}}
    pub(crate) fn reset(&mut self){if let Some(processor)=&mut self.processor{processor.reset();}}
    fn refresh(&mut self) {
        let generation=GENERATION.load(Ordering::Acquire);
        if generation!=self.generation {
            if let Ok(factory)=FACTORY.get_or_init(Default::default).try_lock() {
                self.processor=factory.as_ref().map(|factory|factory(self.rate,self.channels));
                self.generation=generation;
            }
        }
    }
    pub(crate) fn frame(&mut self,frame:&mut[f32]){
        self.refresh();
        if let Some(processor)=&mut self.processor {processor.frame(frame);}
    }
}
















