use serde::{Deserialize, Serialize};
use serde_json::Value;

pub mod methods {
    pub const WORKER_PING: &str = "worker.ping";
    pub const WORKER_HEALTH: &str = "worker.health";
    pub const WORKER_SHUTDOWN: &str = "worker.shutdown";

    pub const PLAYER_OUTPUT_DEVICES: &str = "player.outputDevices";

    pub const PLAYER_PLAY_SESSION: &str = "player.playSession";
    pub const PLAYER_PREPARE_TRANSITION: &str = "player.prepareTransition";
    pub const PLAYER_CANCEL_TRANSITION: &str = "player.cancelTransition";
    pub const PLAYER_TRANSITION_STATE: &str = "player.transitionState";
    pub const PLAYER_PREPARE_SOURCE: &str = "player.prepareSource";
    pub const PLAYER_SOURCE_STATE: &str = "player.sourceState";
    pub const PLAYER_CANCEL_SOURCE: &str = "player.cancelSource";
    pub const PLAYER_ACTIVATE_SOURCE: &str = "player.activateSource";
    pub const PLAYER_RESUME: &str = "player.resume";
    pub const PLAYER_PAUSE: &str = "player.pause";
    pub const PLAYER_STOP: &str = "player.stop";
    pub const PLAYER_SEEK: &str = "player.seek";
    pub const PLAYER_SET_VOLUME: &str = "player.setVolume";
    pub const PLAYER_SET_MUTED: &str = "player.setMuted";
    pub const PLAYER_SET_SPEED: &str = "player.setSpeed";
    pub const PLAYER_SET_OUTPUT_DEVICE: &str = "player.setOutputDevice";
    pub const PLAYER_STATE: &str = "player.state";

    pub const DOWNLOAD_ENQUEUE: &str = "download.enqueue";
    pub const DOWNLOAD_EVENT: &str = "download.event";


    pub const SCAN_MUSIC_DIR: &str = "scan.musicDir";
    pub const SCAN_TRACK: &str = "scan.track";
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerRequest {
    pub id: String,
    pub method: String,
    pub payload: Value,
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum WorkerMessage {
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

pub fn encode_line<T: Serialize>(message: &T) -> Result<String, String> {
    let mut line = serde_json::to_string(message).map_err(|err| err.to_string())?;
    line.push('\n');
    Ok(line)
}

pub fn decode_request(line: &str) -> Result<WorkerRequest, String> {
    serde_json::from_str(line).map_err(|err| err.to_string())
}

pub fn decode_message(line: &str) -> Result<WorkerMessage, String> {
    serde_json::from_str(line).map_err(|err| err.to_string())
}



pub fn write_shared_message(
    stdout: &std::sync::Arc<std::sync::Mutex<std::io::Stdout>>,
    message: &WorkerMessage,
) -> Result<(), String> {
    let mut stdout = stdout.lock().map_err(|err| err.to_string())?;
    write_message(&mut *stdout, message)
}

pub fn write_message<W: std::io::Write>(stdout: &mut W, message: &WorkerMessage) -> Result<(), String> {
    let encoded = encode_line(message)?;
    stdout
        .write_all(encoded.as_bytes())
        .and_then(|_| stdout.flush())
        .map_err(|err| err.to_string())
}


