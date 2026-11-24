use super::*;

pub(crate) fn shutdown(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(audio) = app.try_state::<AudioWorkerState>() {
        let _ = audio.shutdown();
    }
}

impl AudioWorkerState {
    pub(super) fn check_open(&self) -> Result<(), String> {
        if self.closing.load(Ordering::Acquire) {
            Err("Audio worker is shutting down".into())
        } else {
            Ok(())
        }
    }

    pub(crate) fn shutdown(&self) -> Result<(), String> {
        self.closing.store(true, Ordering::Release);
        let mut worker = self.worker.lock().map_err(|error| error.to_string())?;
        worker.stop();
        if worker.is_running()? {
            return Err("Audio worker termination is not confirmed".into());
        }
        self.file_channels.lock().map_err(|_|"File sessions unavailable")?.clear();
        self.confirm_provider_media(None)
    }
}


