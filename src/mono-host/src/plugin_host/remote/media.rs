use crate::models::plugin_host::music_provider::SourceIdentity;
pub const MAX_MEDIA:usize=128*1024*1024;
pub struct MediaReceipt{pub source:SourceIdentity,pub bytes:usize,pub sha256:String}
