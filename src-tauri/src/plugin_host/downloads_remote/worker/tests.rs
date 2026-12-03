use super::*;
fn request(payload: Value) -> WorkerRequest {
    WorkerRequest { id: "test".into(), method: "download.control".into(), payload }
}
#[test]
fn completed_task_cannot_be_controlled() {
    let (sender, _) = mpsc::sync_channel(1);
    let controls = control::Controls::default();
    let response = handle_request(&sender, &controls, request(json!({"taskId":"finished","action":"pause"})), 0).unwrap();
    assert!(inactive_control(&response,"finished"));
}
#[test]
fn invalid_control_is_rejected() {
    let (sender, _) = mpsc::sync_channel(1);
    let controls = control::Controls::default();
    assert!(handle_request(&sender, &controls, request(json!({"taskId":"task","action":"invalid"})), 0).is_err());
}
