use serde::Serialize;

#[derive(Clone,Default,Serialize)]
#[serde(rename_all="camelCase")]
pub struct ScanProgress {
    pub running:bool,
    pub canceling:bool,
    pub current_folder:String,
    pub completed_folders:usize,
    pub total_folders:usize,
    pub scanned_tracks:usize,
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct ScanOutcome {
    pub job_id:String,
    pub status:&'static str,
    pub error:Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scan_revision: Option<u64>,
}
