use super::*;
use crate::plugin_host::{requests::Deadline, downloads_remote::{downloads::DownloadTrackRequest,models::download_record::{PreparedDownload,DownloadAdmission}}};
use std::time::Duration;
fn control()->Control {Control::new(Deadline::after(Duration::from_secs(10)))}
#[test]
fn unresolved_tasks_are_saved_and_deduplicated_before_download() {
    let root=std::env::temp_dir().join(format!("mono-download-queue-{}",uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let engine=Domains::open(&root).unwrap();
    let request:DownloadTrackRequest=serde_json::from_value(json!({"downloadDir":root,"track":{"id":1,"path":"plugin://source/1","title":"Unresolved","sourceName":"Test","sourceId":"1"}})).unwrap();
    let PreparedDownload::New(target)=prepare_enqueue(&engine,request.clone(),&control()).unwrap() else {panic!("new task expected")};
    let item=target.item.clone();
    admit(&engine,DownloadAdmission::New{target,run:"attempt-one".into()},&control()).unwrap();
    let snapshot=snapshot(&engine,&control()).unwrap();
    assert_eq!(snapshot["downloading"][0]["status"],"queued");
    assert_eq!(snapshot["pendingKeys"][0],"Test:1");
    assert!(matches!(prepare_enqueue(&engine,request,&control()).unwrap(),PreparedDownload::Existing(_)));
    let event=|status:&str|DownloadQueueEvent{task_id:"attempt-one".into(),status:status.into(),progress:0,file_path:None,lyrics_path:None,error:None};
    apply_event(&engine,event("resolving"),&control()).unwrap().unwrap();
    ready(&engine,item.clone(),"attempt-one",&control()).unwrap();
    apply_event(&engine,event("failed"),&control()).unwrap().unwrap();
    let target=prepare_retry(&engine,&item.id,&control()).unwrap();
    admit(&engine,DownloadAdmission::Retry{target,run:"attempt-two".into()},&control()).unwrap();
    // A late result from the old attempt cannot overwrite the retried task.
    assert!(ready(&engine,item,"attempt-one",&control()).is_err());
    assert_eq!(snapshot_status(&engine),"queued");
    recover(&engine,&control()).unwrap();
    assert_eq!(snapshot_status(&engine),"failed");
    engine.close(&control()).unwrap();drop(engine);
    std::fs::remove_dir_all(&root).unwrap();
}
fn snapshot_status(engine:&Domains)->String {snapshot(engine,&control()).unwrap()["downloading"][0]["status"].as_str().unwrap().into()}
