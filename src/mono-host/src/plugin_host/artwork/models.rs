use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct CoverImage {
    pub mime_type: String,
    pub data: Vec<u8>,
}

