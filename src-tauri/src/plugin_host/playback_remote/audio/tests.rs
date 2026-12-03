use super::*;
fn request(method: &str, payload: Value) -> WorkerRequest {
    WorkerRequest { id: "test".into(), method: method.into(), payload }
}
#[test]
fn idle_state_does_not_require_output_device() {
    let mut runtime = AudioWorkerRuntime::new(String::new());
    let response = handle_request(&mut runtime, request(methods::PLAYER_STATE, json!({})));
    assert!(matches!(response, WorkerMessage::Response { ok: true, payload: Some(value), .. } if value["isPlaying"] == false));
}
#[test]
fn malformed_seek_returns_error() {
    let mut runtime = AudioWorkerRuntime::new(String::new());
    assert!(matches!(handle_request(&mut runtime, request(methods::PLAYER_SEEK, json!({"seconds":"bad"}))), WorkerMessage::Response { ok: false, .. }));
}
