use super::{parse, Document, Profile, MAX_BYTES};
use crate::{models::plugin_host::{HostError, Result}, plugin_host::storage_files::TaskFiles};
use std::{io::{self, Write}, path::PathBuf};

/// Only this host-selected location is used; a document never supplies paths.
pub(crate) struct ProfileFiles { root: PathBuf, name: String }
impl ProfileFiles {
    
    pub(crate) fn named(app_data: PathBuf, name: &str) -> Result<Self> {
        super::catalog::validate_name(name)?;
        Ok(Self {root:app_data.join("profiles").join(name),name:name.into()})
    }
    
    pub(super) fn compose_sources(&self, document: Document, manifests: &[crate::models::plugin_host::Manifest]) -> Result<Profile> {
        let mut profile=super::include::expand(super::compose_base(document, manifests)?, self)?;
        profile.name=self.name.clone();
        profile.snapshot["profile"]=serde_json::json!(self.name);
        Ok(profile)
    }
    pub(super) fn include_text(&self, relative: &std::path::Path) -> Result<(PathBuf, String)> {
        let files = TaskFiles::read_scope(self.root.clone()).map_err(|_| HostError::invalid("Profile storage is unavailable"))?;
        let path = self.root.join(relative);
        let canonical = files.canonicalize(&path).map_err(|_| HostError::invalid("Include file is missing or outside its file scope"))?;
        let text = files.read_text(&path, MAX_BYTES as u64).map_err(|_| HostError::invalid("Cannot read Include file (64 KiB limit, UTF-8 required)"))?;
        Ok((canonical, text))
    }
    pub(crate) fn read(&self) -> Result<Document> {
        let files = TaskFiles::read_scope(self.root.clone()).map_err(|_| HostError::invalid("Profile storage is unavailable"))?;
        match files.read_text(&self.root.join("cordis.patch.json"), MAX_BYTES as u64) {
            Ok(text) => parse(&text).map_err(|error|HostError::new(error.code,format!("Profile {}: {}",self.name,error.message))),
            Err(error) if error.kind() == io::ErrorKind::NotFound && self.name=="desktop" => Ok(Document::default()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Err(HostError::new(crate::models::plugin_host::ErrorCode::NotFound,format!("Profile {} does not exist",self.name))),
            Err(_) => Err(HostError::invalid(&format!("Cannot read profile {}",self.name))),
        }
    }
    pub(crate) fn ensure_exists(&self)->Result<()> {
        let files=TaskFiles::read_scope(self.root.clone()).map_err(|_|HostError::invalid("Profile storage is unavailable"))?;
        match files.metadata(&self.root.join("cordis.patch.json")) {
            Ok(_)=>Ok(()),
            Err(error) if error.kind()==io::ErrorKind::NotFound && self.name=="desktop"=>Ok(()),
            Err(error) if error.kind()==io::ErrorKind::NotFound=>Err(HostError::new(crate::models::plugin_host::ErrorCode::NotFound,"Profile does not exist")),
            Err(_)=>Err(HostError::invalid("Profile file is unavailable")),
        }
    }
    pub(crate) fn write(&self, document: &Document) -> Result<()> {
        let bytes = serde_json::to_vec_pretty(document).map_err(|_| HostError::invalid("Invalid profile document"))?;
        if bytes.len() > MAX_BYTES { return Err(HostError::invalid("Profile exceeds 64 KiB")); }
        let files = TaskFiles::new(self.root.clone()).map_err(|_| HostError::invalid("Profile storage is unavailable"))?;
        files.replace(&self.root.join("cordis.patch.json"), &bytes).map_err(|_| HostError::invalid("Cannot save desktop profile"))
    }
    pub(super) fn create(&self, document:&Document)->Result<()> {
        let bytes=serde_json::to_vec_pretty(document).map_err(|_|HostError::invalid("Invalid profile document"))?;
        if bytes.len()>MAX_BYTES{return Err(HostError::invalid("Profile exceeds 64 KiB"));}
        let files=TaskFiles::new(self.root.clone()).map_err(|_|HostError::invalid("Profile storage is unavailable"))?;
        let mut pending=files.begin().map_err(|_|HostError::invalid("Cannot stage new profile"))?;
        pending.write_all(&bytes).map_err(|_|HostError::invalid("Cannot write new profile"))?;
        pending.publish_into(&self.root.join("cordis.patch.json")).map_err(|error|HostError::new(if error.kind()==io::ErrorKind::AlreadyExists {crate::models::plugin_host::ErrorCode::Conflict}else{crate::models::plugin_host::ErrorCode::ServiceUnavailable},"Cannot create profile without overwriting an existing file"))
    }
}
