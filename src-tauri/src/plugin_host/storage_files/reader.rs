use super::super::file_operations::ManagedFile;
use std::{io::{self, Cursor, Read, Seek, SeekFrom}, sync::{Weak, atomic::{AtomicBool, Ordering}}};

enum Source {
    File(ManagedFile),
    Bytes(Cursor<Vec<u8>>),
}

/// A local reader never exports the underlying OS handle to its consumer.
pub(crate) struct Reader {
    source: Source,
    storage: Weak<AtomicBool>,
    consumer: Weak<AtomicBool>,
    cache_lease: Option<super::LocalFile>,
    asset_lease: Option<std::sync::Arc<dyn Send+Sync>>,
}
impl Reader {
    pub(crate) fn len(&self) -> io::Result<u64> { self.check()?;
        match &self.source {
            Source::File(file) => file.len(),
            Source::Bytes(bytes) => Ok(bytes.get_ref().len() as u64),
        } }
    pub(super) fn new(file: ManagedFile, storage: Weak<AtomicBool>, consumer: Weak<AtomicBool>) -> Self {
        Self { source: Source::File(file), storage, consumer, cache_lease: None, asset_lease: None }
    }
    pub(super) fn from_bytes(bytes: Vec<u8>, storage: Weak<AtomicBool>, consumer: Weak<AtomicBool>) -> Self {
        Self { source: Source::Bytes(Cursor::new(bytes)), storage, consumer, cache_lease: None, asset_lease: None }
    }
    pub(crate) fn with_cache_lease(mut self, lease: super::LocalFile) -> Self {
        self.cache_lease = Some(lease);
        self
    }
    pub(crate) fn with_asset_lease(mut self,asset:std::sync::Arc<dyn Send+Sync>)->Self{self.asset_lease=Some(asset);self}
    fn check(&self) -> io::Result<()> {
        if [&self.storage, &self.consumer].iter().all(|lease| lease.upgrade().is_some_and(|lease| lease.load(Ordering::Acquire))) { Ok(()) }
        else { Err(io::Error::new(io::ErrorKind::PermissionDenied, "File reader authorization expired")) }
    }
}
impl Read for Reader {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> { self.check()?;
        match &mut self.source {
            Source::File(file) => file.read(buffer),
            Source::Bytes(bytes) => bytes.read(buffer),
        } }
}
impl Seek for Reader {
    fn seek(&mut self, position: SeekFrom) -> io::Result<u64> { self.check()?;
        match &mut self.source {
            Source::File(file) => file.seek(position),
            Source::Bytes(bytes) => bytes.seek(position),
        } }
}
