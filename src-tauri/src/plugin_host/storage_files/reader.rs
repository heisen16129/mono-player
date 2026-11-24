use super::super::file_operations::ManagedFile;
use std::{io::{self, Read, Seek, SeekFrom}, sync::{Weak, atomic::{AtomicBool, Ordering}}};

/// A local reader never exports the underlying OS handle to its consumer.
pub(crate) struct Reader {
    file: ManagedFile,
    storage: Weak<AtomicBool>,
    consumer: Weak<AtomicBool>,
}
impl Reader {
    pub(crate) fn len(&self) -> io::Result<u64> { self.check()?; self.file.len() }
    pub(super) fn new(file: ManagedFile, storage: Weak<AtomicBool>, consumer: Weak<AtomicBool>) -> Self {
        Self { file, storage, consumer }
    }
    fn check(&self) -> io::Result<()> {
        if [&self.storage, &self.consumer].iter().all(|lease| lease.upgrade().is_some_and(|lease| lease.load(Ordering::Acquire))) { Ok(()) }
        else { Err(io::Error::new(io::ErrorKind::PermissionDenied, "File reader authorization expired")) }
    }
}
impl Read for Reader {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> { self.check()?; self.file.read(buffer) }
}
impl Seek for Reader {
    fn seek(&mut self, position: SeekFrom) -> io::Result<u64> { self.check()?; self.file.seek(position) }
}
