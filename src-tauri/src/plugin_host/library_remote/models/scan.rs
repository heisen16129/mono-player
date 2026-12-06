use serde::Serialize;

#[derive(Clone,Default,Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ScanProgress {
    pub(crate) running:bool,
    pub(crate) canceling:bool,
    pub(crate) current_folder:String,
    pub(crate) completed_folders:usize,
    pub(crate) total_folders:usize,
    pub(crate) scanned_tracks:usize,
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ScanOutcome {
    pub(crate) job_id:String,
    pub(crate) status:&'static str,
    pub(crate) error:Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) scan_revision: Option<u64>,
}
