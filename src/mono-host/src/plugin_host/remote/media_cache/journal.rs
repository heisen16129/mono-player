use super::*;
use crate::{models::sqlite_domain::MediaIntent,plugin_host::{storage::{domain::{Domains,WeakDomains},sqlite::{Control},domain::media},requests::Deadline}};
use std::io::{Read,Seek,SeekFrom};

pub(super) struct Journal {
    storage:WeakDomains,
    root:PathBuf,
}
impl Journal {
    pub(super) fn new(storage:&Domains,root:PathBuf)->Self {
        Self{storage:storage.downgrade(),root}
    }
    pub(super) fn initialized(&self)->bool { fs::is_file(self.root.join("media-journal.lock")) }
    // The permanent gate serializes intent publication and cleanup across
    // processes, including the gap before an entry's own lease exists.
    pub(super) fn gate(&self)->Result<File> {
        fs::create_dir_all(&self.root).map_err(|_|unavailable())?;
        let metadata=fs::symlink_metadata(&self.root).map_err(|_|unavailable())?;
        if !metadata.is_dir() || !ordinary(&metadata){return Err(unavailable());}
        let path=self.root.join("media-journal.lock");
        if let Ok(metadata)=fs::symlink_metadata(&path){if !metadata.is_file() || !ordinary(&metadata){return Err(unavailable());}}
        let file=File::open(path,true,false).map_err(|_|unavailable())?;
        file.try_lock().map_err(|_|HostError::new(ErrorCode::Conflict,"Media journal is busy"))?;
        Ok(file)
    }
    fn engine(&self)->Result<Domains>{self.storage.upgrade().ok_or_else(unavailable)}

    pub(super) fn forget(&self,entry:&Entry)->Result<()> {
        media::forget(&self.engine()?,&entry.id,entry.nonce.as_deref().ok_or_else(unavailable)?,&control())
    }
    pub(super) fn recover(&self,active:&BTreeMap<String,Arc<Entry>>)->Result<usize> {
        let rows=media::list(&self.engine()?,&control())?;
        let mut removed=0;
        for MediaIntent{id,parent,nonce,download:_} in rows {
            if active.contains_key(&id){continue;}
            if uuid::Uuid::parse_str(&id).is_err() || uuid::Uuid::parse_str(&nonce).is_err(){return Err(unavailable());}
            let parent=PathBuf::from(parent);if !parent.is_absolute(){return Err(unavailable());}
            let entry=Entry{directory:parent.join(format!("media-{id}")),parent,id,nonce:Some(nonce),lease:Mutex::default(),created:AtomicBool::new(true),foreign:AtomicBool::new(false),writing:AtomicBool::new(false),held:AtomicBool::new(false),live:AtomicBool::new(false)};
            match fs::symlink_metadata(&entry.directory) {
                Err(error) if error.kind()==std::io::ErrorKind::NotFound=>{self.forget(&entry)?;removed+=1;continue;},
                Ok(metadata) if metadata.is_dir() && ordinary(&metadata)=>{},
                _=>continue,
            }
            if fs::canonicalize(&entry.directory).ok().as_ref().and_then(|path|path.parent())!=Some(entry.parent.as_path()){continue;}
            let marker=entry.directory.join("owner.lock");
            // A crash before marker creation can leave only an empty directory.
            if matches!(fs::symlink_metadata(&marker),Err(error) if error.kind()==std::io::ErrorKind::NotFound) {
                if fs::remove_dir(&entry.directory).is_ok(){self.forget(&entry)?;removed+=1;}
                continue;
            }
            let Ok(lease)=open_lease(&entry)else{continue;};
            *entry.lease.lock().map_err(|_|unavailable())?=Some(lease);
            if remove_owned(&entry){self.forget(&entry)?;removed+=1;}
        }
        Ok(removed)
    }
}
pub(super) fn open_lease(entry:&Entry)->Result<File> {
    let marker=entry.directory.join("owner.lock");
    let metadata=fs::symlink_metadata(&marker).map_err(|_|unavailable())?;
    if !metadata.is_file() || !ordinary(&metadata) || metadata.len()!=36{return Err(unavailable());}
    let mut lease=File::open(marker,false,false).map_err(|_|unavailable())?;
    lease.try_lock().map_err(|_|unavailable())?;
    if !matches_marker(&mut lease,entry){return Err(unavailable());}
    Ok(lease)
}

pub(super) fn matches_marker(file:&mut File,entry:&Entry)->bool {
    let mut bytes=Vec::new();file.seek(SeekFrom::Start(0)).is_ok() && file.take(37).read_to_end(&mut bytes).is_ok() && entry.nonce.as_ref().is_some_and(|nonce|nonce.as_bytes()==bytes)
}

fn control()->Control{Control::new(Deadline::after(std::time::Duration::from_secs(5)))}
