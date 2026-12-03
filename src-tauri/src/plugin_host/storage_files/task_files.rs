use super::super::file_operations::{ManagedDirectory,ManagedFile};
use std::{io::{self,Read,Write},path::{Path,PathBuf},sync::{Arc,atomic::{AtomicBool,Ordering}}};

/// Process-local file service used only inside a host-owned download worker task.
pub(crate) struct TaskFiles{lease:Arc<AtomicBool>,files:ManagedDirectory}
pub(crate) struct PendingFile{files:ManagedDirectory,path:PathBuf,file:Option<ManagedFile>,_ownership:super::staging::Staging}
impl TaskFiles{
    pub(crate) fn remove_tree(&self,path:&Path)->io::Result<()>{self.files.remove_tree(path)}
    pub(crate) fn inspect(&self,path:&Path)->io::Result<std::fs::Metadata>{self.files.inspect(path)}
    pub(crate) fn create_directory_new(&self,path:&Path)->io::Result<()>{self.files.create_directory_new(path)}
    pub(crate) fn remove_directory(&self,path:&Path)->io::Result<()>{self.files.remove_directory(path)}
    pub(crate) fn open_rw(&self,path:&Path,create:bool,exclusive:bool)->io::Result<ManagedFile>{self.files.open_rw(path,create,exclusive)}
    pub(crate) fn rename(&self,from:&Path,to:&Path)->io::Result<()>{self.files.rename(from,to)}
    pub(crate) fn entries(&self,path:&Path)->io::Result<std::fs::ReadDir>{self.files.read_dir(path)}
    
    pub(crate) fn new(root:PathBuf)->io::Result<Self>{
        let scope=Self::read_scope(root)?;
        scope.files.ensure_directory(scope.files.root())?;Ok(scope)
    }
    pub(crate) fn read_scope(root:PathBuf)->io::Result<Self>{
        if !root.is_absolute(){return Err(io::ErrorKind::InvalidInput.into());}
        let lease=Arc::new(AtomicBool::new(true));
        let files=super::super::file_operations::worker_scope(root,Arc::downgrade(&lease));
        Ok(Self{lease,files})
    }
    pub(crate) fn open(&self,path:&Path)->io::Result<ManagedFile>{self.files.open(path)}
    pub(crate) fn is_file(&self,path:&Path)->bool{self.files.metadata(path).is_ok()}
    pub(crate) fn metadata(&self,path:&Path)->io::Result<std::fs::Metadata>{self.files.metadata(path)}
    pub(crate) fn remove(&self,path:&Path)->io::Result<()>{self.files.remove_file(path)}
    pub(crate) fn list_files(&self)->io::Result<Vec<PathBuf>>{
        Ok(self.files.read_dir(self.files.root())?.filter_map(Result::ok).map(|entry|entry.path()).filter(|path|self.is_file(path)).collect())
    }
    pub(crate) fn walk_files(&self,visit:impl FnMut(&Path)->Result<(),String>)->Result<(),String>{self.files.walk_files(visit)}
    pub(crate) fn walk_entries(&self,visit:impl FnMut(&Path,&std::fs::Metadata)->Result<(),String>)->Result<(),String>{self.files.walk_entries(visit)}
    pub(crate) fn canonicalize(&self,path:&Path)->io::Result<PathBuf>{self.files.canonicalize(path)}
    pub(crate) fn read_text(&self,path:&Path,max_bytes:u64)->io::Result<String>{
        let mut bytes=Vec::new();self.open(path)?.take(max_bytes.saturating_add(1)).read_to_end(&mut bytes)?;
        if bytes.len() as u64>max_bytes{return Err(io::Error::new(io::ErrorKind::InvalidData,"Text file exceeds size limit"));}
        String::from_utf8(bytes).map_err(|_|io::ErrorKind::InvalidData.into())
    }
    pub(crate) fn begin(&self)->io::Result<PendingFile>{
        let (ownership,file)=super::staging::Staging::create(&self.files,self.files.root())?;
        Ok(PendingFile{files:self.files.clone(),path:ownership.path().to_path_buf(),file:Some(file),_ownership:ownership})
    }
    pub(crate) fn save(&self,stem:&str,extension:&str,data:&[u8])->io::Result<PathBuf>{super::write_unique(&self.files,stem,extension,data)}
    pub(crate) fn replace(&self,path:&Path,data:&[u8])->io::Result<()>{
        super::write_named(&self.files,path,data,||Ok::<_,()>(())).map_err(|_|io::Error::new(io::ErrorKind::Other,"File replacement failed"))?;
        self.files.sync_directory()
    }
    pub(crate) fn edit<T>(&self,path:&Path,operation:impl FnOnce(&Path)->Result<T,String>)->Result<T,String>{self.files.native_file(path,operation)}
}
impl Drop for TaskFiles{fn drop(&mut self){self.lease.store(false,Ordering::Release);}}
impl PendingFile{
    pub(crate) fn publish_into(mut self,path:&Path)->io::Result<()>{
        if let Some(file)=self.file.take(){file.sync_all()?;drop(file);}
        self.files.publish_new(&self.path,path)?;
        self.files.sync_directory()
    }

    pub(crate) fn set_permissions(&self,permissions:std::fs::Permissions)->io::Result<()>{self.file.as_ref().ok_or(io::ErrorKind::BrokenPipe)?.set_permissions(permissions)}
    pub(crate) fn replace_into(mut self,path:&Path)->io::Result<()>{
        if let Some(file)=self.file.take(){file.sync_all()?;drop(file);}
        self.files.replace(&self.path,path)?;self.files.sync_directory()
    }
    pub(crate) fn path(&self)->&Path{&self.path}
    pub(crate) fn finish(mut self,stem:&str,extension:&str)->io::Result<PathBuf>{
        if stem.is_empty() || extension.is_empty() || [stem,extension].iter().any(|value|value.chars().any(|c|c.is_control() || "/\\:".contains(c)) || *value==".." || *value=="."){return Err(io::ErrorKind::InvalidInput.into());}
        if let Some(file)=self.file.take(){file.sync_all()?;drop(file);}
        for index in 0..10000{
            let name=if index==0{format!("{stem}.{extension}")}else{format!("{stem} ({index}).{extension}")};
            let target=self.files.root().join(name);
            match self.files.publish_new(&self.path,&target){Ok(())=>return Ok(target),Err(error) if error.kind()==io::ErrorKind::AlreadyExists=>continue,Err(error)=>return Err(error)}
        }
        Err(io::ErrorKind::AlreadyExists.into())
    }
    pub(crate) fn sync_all(&self)->io::Result<()>{self.file.as_ref().ok_or(io::ErrorKind::BrokenPipe)?.sync_all()}
}
impl Write for PendingFile{
    fn write(&mut self,data:&[u8])->io::Result<usize>{self.file.as_mut().ok_or(io::ErrorKind::BrokenPipe)?.write(data)}
    fn flush(&mut self)->io::Result<()>{self.file.as_mut().ok_or(io::ErrorKind::BrokenPipe)?.flush()}
}
impl Drop for PendingFile{fn drop(&mut self){drop(self.file.take());}}
