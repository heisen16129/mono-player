use crate::workers::manager::WorkerProcess;

#[derive(Clone)]
pub struct ScanTaskHandle {
    pub pid:u32,
    control:crate::plugin_host::subprocess::worker::Control,
}
impl ScanTaskHandle {
    pub fn new(worker:&WorkerProcess)->Self{Self{pid:worker.id(),control:worker.control()}}
    pub fn kill(&self)->Result<(),String>{self.control.kill()}
}

pub struct ProcessWatch {
    done:std::sync::Arc<std::sync::atomic::AtomicBool>,
    thread:Option<std::thread::JoinHandle<()>>,
}
impl ProcessWatch {
    pub fn new(handle:ScanTaskHandle,active:impl Fn()->bool+Send+'static)->Self {
        use std::sync::{Arc,atomic::{AtomicBool,Ordering}};
        let done=Arc::new(AtomicBool::new(false));let watching=Arc::clone(&done);
        let thread=std::thread::spawn(move ||{
            while !watching.load(Ordering::Acquire) {
                if !active(){let _=handle.kill();break;}
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
        });
        Self{done,thread:Some(thread)}
    }
}
impl Drop for ProcessWatch {
    fn drop(&mut self){
        self.done.store(true,std::sync::atomic::Ordering::Release);
        if let Some(thread)=self.thread.take(){let _=thread.join();}
    }
}
