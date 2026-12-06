use crate::{
    plugin_host::{playback_remote::audio::AudioWorkerState, storage::application::store},
    workers::protocol::{methods, WorkerMessage, WorkerRequest},
};
use serde_json::json;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const KEY: &str = "playbackVolume";
pub(crate) static WRITE_LOCK: Mutex<()> = Mutex::new(());

pub(crate) fn restore(app: &AppHandle) -> Result<(), String> {
    let values = store::read_values(app)?;
    let Some(volume) = values.get(KEY).and_then(|value| value.as_f64())
        .filter(|volume| (0.0..=1.0).contains(volume))
    else {
        return Ok(());
    };
    let response = app.state::<AudioWorkerState>().request(&WorkerRequest {
        id: "restore-volume".into(),
        method: methods::PLAYER_SET_VOLUME.into(),
        payload: json!({ "volume": volume }),
    })?;
    match response {
        WorkerMessage::Response { ok: true, .. } => Ok(()),
        _ => Err("Audio worker rejected the saved volume".into()),
    }
}

pub(crate) fn save(app: &AppHandle, volume: f64) -> Result<(), String> {
    store::update_values(app, |values| {
        values.insert(KEY.into(), json!(volume));
        Ok(())
    })
}
