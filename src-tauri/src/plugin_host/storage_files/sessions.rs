use super::Reader;
use std::{collections::BTreeMap, io::{self, Read, Seek, SeekFrom}};

/// Host-side session state; worker identity comes from the host transport.
#[derive(Default)]
pub(crate) struct ReadSessions { entries: BTreeMap<String, (String, Reader)> }
impl ReadSessions {
    pub(crate) fn insert(&mut self, worker: &str, reader: Reader) -> io::Result<(String, u64)> {
        if self.entries.len() >= 8 || uuid::Uuid::parse_str(worker).is_err() {
            return Err(io::Error::new(io::ErrorKind::PermissionDenied, "Invalid worker or session limit"));
        }
        let size = reader.len()?;
        let id = uuid::Uuid::new_v4().to_string();
        self.entries.insert(id.clone(), (worker.into(), reader));
        Ok((id, size))
    }
    pub(crate) fn read_at(&mut self, worker: &str, id: &str, offset: u64, max_bytes: usize) -> io::Result<Vec<u8>> {
        if !(1..=super::read_transport::READ_BLOCK_SIZE).contains(&max_bytes) { return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid read size")); }
        let (_, reader) = self.entries.get_mut(id).filter(|(owner, _)| owner == worker)
            .ok_or_else(||io::Error::new(io::ErrorKind::PermissionDenied, "Unknown read session"))?;
        if offset > reader.len()? { return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid read offset")); }
        reader.seek(SeekFrom::Start(offset))?;
        let mut data = vec![0; max_bytes];
        let size = reader.read(&mut data)?;
        data.truncate(size);
        Ok(data)
    }
    pub(crate) fn close(&mut self, worker: &str, id: &str) -> bool {
        if self.entries.get(id).is_some_and(|(owner, _)| owner == worker) { self.entries.remove(id); true } else { false }
    }
    pub(crate) fn close_worker(&mut self, worker: &str) { self.entries.retain(|_, (owner, _)| owner != worker); }
}
