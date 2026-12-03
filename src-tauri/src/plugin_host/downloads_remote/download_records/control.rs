
use crate::plugin_host::downloads_remote::models::download_record::DownloadRecord;



pub(crate) const CHANGED: &str = "下载状态已变化，请刷新后重试";
pub(crate) const MISSING: &str = "下载记录不存在";









// Acknowledgements belong to the host's actual task state, independent of the
// requesting UI instance. The opaque run still prevents replacing a newer task.
pub(crate) fn acknowledged_control(app: &tauri::AppHandle, run: &str,action:&str) {
    use tauri::Manager;
    use crate::{plugin_host::downloads_remote::repository::downloads_domain,plugin_host::downloads_remote::models::download_record::DownloadControlAction as Action,plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};
    let action=if action=="pause"{Action::Pause}else{Action::Resume};
    let result=downloads_domain::acknowledge_control(&app.state::<Domains>(),run,action,&Control::new(Deadline::after(std::time::Duration::from_secs(5))));
    match result {
        Ok(Some(item)) => publish(app,item),
        Ok(None) => {}
        Err(error) if error.code == crate::models::plugin_host::ErrorCode::Conflict => {}
        Err(error) => eprintln!("[downloads] control acknowledgement failed: {error}"),
    }
}
pub(crate) fn publish(app:&tauri::AppHandle,item:DownloadRecord){
    let _=crate::plugin_host::service_events::emit_download(app,&crate::plugin_host::downloads_remote::downloads::DownloadQueueEvent{task_id:item.id,status:item.status,progress:item.progress,file_path:item.file_path,lyrics_path:item.lyrics_path,error:item.error});
}




