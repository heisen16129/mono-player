use super::*;
impl AudioWorkerState {
    pub(super) fn start_restart_monitor(&self)->Result<(),String>{
        use crate::plugin_host::subprocess::restart::{self,Policy,Mode};
        let alive=Arc::downgrade(&self.closing);let closing=alive.clone();
        let probe=Arc::downgrade(&self.worker);let worker=probe.clone();
        let cache=Arc::downgrade(&self.cache_dir);let output=Arc::downgrade(&self.desired_output);let files=Arc::downgrade(&self.file_channels);
        let service=Arc::downgrade(&self.subprocess);
        let extension=Arc::downgrade(&self.desired_audio_extension);
        restart::watch(Policy{mode:Mode::OnFailure,max_retries:3,initial_delay_ms:500,max_delay_ms:10000,reset_after_ms:60000},
            move||alive.upgrade().is_some_and(|closing|!closing.load(Ordering::Acquire)),
            move||{let worker=probe.upgrade()?;let mut worker=worker.try_lock().ok()?;worker.is_running().ok().map(|running|!running)},
            move||{
                let stopped=||closing.upgrade().is_none_or(|closing|closing.load(Ordering::Acquire));
                if stopped(){return Err("Audio shutdown cancelled restart".into());}
                let worker=worker.upgrade().ok_or("Audio owner was released")?;let mut current=worker.lock().map_err(|error|error.to_string())?;
                if stopped(){return Err("Audio shutdown cancelled restart".into());}
                if current.is_running()?{return Ok(());}
                if !current.stop_confirmed(){return Err("Old audio process tree cleanup is unconfirmed".into());}
                files.upgrade().ok_or("Audio file sessions were released")?.lock().map_err(|error|error.to_string())?.clear();
                let cache=cache.upgrade().ok_or("Audio cache was released")?.lock().map_err(|error|error.to_string())?.clone();
                let service=service.upgrade().ok_or("Process service was released")?;
                if stopped(){return Err("Audio shutdown cancelled restart".into());}
                let owner=closing.clone();let mut next=start_audio_worker_owned(&service,&cache,Arc::new(move||owner.upgrade().is_some_and(|closing|!closing.load(Ordering::Acquire))))?;
                let device=output.upgrade().ok_or("Audio settings were released")?.lock().map_err(|error|error.to_string())?.clone();
                if let Some(device)=device{
                    let request=WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method:methods::PLAYER_SET_OUTPUT_DEVICE.into(),payload:json!({"deviceId":device})};
                    if !matches!(next.request(&request)?,WorkerMessage::Response{ok:true,..}){return Err("Cannot restore audio output device".into());}
                }
                let controls=extension.upgrade().ok_or("Audio extension was released")?.lock().map_err(|e|e.to_string())?.clone();
                for (method,payload) in controls {
                    let request=WorkerRequest{id:uuid::Uuid::new_v4().to_string(),method,payload};
                    if !matches!(next.request(&request)?,WorkerMessage::Response{ok:true,..}){return Err("Cannot restore audio extension".into());}
                }
                if stopped(){next.stop();return Err("Audio shutdown cancelled restart".into());}
                *current=next;Ok(())
            })
    }
}
