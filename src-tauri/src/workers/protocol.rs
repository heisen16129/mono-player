use serde::{Deserialize, Serialize};
use serde_json::Value;

pub(crate) mod methods {
    pub(crate) const WORKER_PING: &str = "worker.ping";
    pub(crate) const WORKER_HEALTH: &str = "worker.health";
    pub(crate) const WORKER_SHUTDOWN: &str = "worker.shutdown";

    pub(crate) const PLAYER_SET_CACHE_DIR: &str = "player.setCacheDir";
    pub(crate) const PLAYER_OUTPUT_DEVICES: &str = "player.outputDevices";

    pub(crate) const PLAYER_PLAY_SESSION: &str = "player.playSession";
    pub(crate) const PLAYER_PLAY_URL: &str = "player.playUrl";
    pub(crate) const PLAYER_PREPARE_TRANSITION: &str = "player.prepareTransition";
    pub(crate) const PLAYER_CANCEL_TRANSITION: &str = "player.cancelTransition";
    pub(crate) const PLAYER_TRANSITION_STATE: &str = "player.transitionState";
    pub(crate) const PLAYER_PREPARE_SOURCE: &str = "player.prepareSource";
    pub(crate) const PLAYER_ACTIVATE_SOURCE: &str = "player.activateSource";
    pub(crate) const PLAYER_RESUME: &str = "player.resume";
    pub(crate) const PLAYER_PAUSE: &str = "player.pause";
    pub(crate) const PLAYER_STOP: &str = "player.stop";
    pub(crate) const PLAYER_SEEK: &str = "player.seek";
    pub(crate) const PLAYER_SET_VOLUME: &str = "player.setVolume";
    pub(crate) const PLAYER_SET_MUTED: &str = "player.setMuted";
    pub(crate) const PLAYER_SET_SPEED: &str = "player.setSpeed";
    pub(crate) const PLAYER_SET_OUTPUT_DEVICE: &str = "player.setOutputDevice";
    pub(crate) const PLAYER_STATE: &str = "player.state";

    pub(crate) const DOWNLOAD_ENQUEUE: &str = "download.enqueue";
    pub(crate) const DOWNLOAD_EVENT: &str = "download.event";


    pub(crate) const SCAN_MUSIC_DIR: &str = "scan.musicDir";
    pub(crate) const SCAN_TRACK: &str = "scan.track";
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkerRequest {
    pub(crate) id: String,
    pub(crate) method: String,
    pub(crate) payload: Value,
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum WorkerMessage {
    Response {
        id: String,
        ok: bool,
        payload: Option<Value>,
        error: Option<String>,
    },
    Event {
        name: String,
        payload: Value,
    },
}

pub(crate) fn encode_line<T: Serialize>(message: &T) -> Result<String, String> {
    let mut line = serde_json::to_string(message).map_err(|err| err.to_string())?;
    line.push('\n');
    Ok(line)
}

pub(crate) fn decode_request(line: &str) -> Result<WorkerRequest, String> {
    serde_json::from_str(line).map_err(|err| err.to_string())
}

pub(crate) fn decode_message(line: &str) -> Result<WorkerMessage, String> {
    serde_json::from_str(line).map_err(|err| err.to_string())
}



pub(crate) fn write_shared_message(
    stdout: &std::sync::Arc<std::sync::Mutex<std::io::Stdout>>,
    message: &WorkerMessage,
) -> Result<(), String> {
    let mut stdout = stdout.lock().map_err(|err| err.to_string())?;
    write_message(&mut *stdout, message)
}

pub(crate) fn write_message<W: std::io::Write>(stdout: &mut W, message: &WorkerMessage) -> Result<(), String> {
    let encoded = encode_line(message)?;
    stdout
        .write_all(encoded.as_bytes())
        .and_then(|_| stdout.flush())
        .map_err(|err| err.to_string())
}


