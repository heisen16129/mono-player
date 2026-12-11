//! Host-issued local service for managed directories. Never exposed through RPC.
use std::{fs::{self, File, Metadata, OpenOptions, ReadDir}, io::{self, Read, Seek, SeekFrom, Write}, path::{Component, Path, PathBuf}, sync::{Weak, atomic::{AtomicBool, Ordering}}};

#[derive(Clone)]
pub(crate) struct ManagedDirectory { root: PathBuf, provider: Weak<AtomicBool>, dependencies:Vec<Weak<AtomicBool>>, 
}
pub(crate) struct ManagedFile{file:File,directory:ManagedDirectory}
fn denied()->io::Error{io::Error::new(io::ErrorKind::PermissionDenied,"Managed file access denied")}
fn plain(path:&Path,directory:bool)->io::Result<Metadata>{let meta=fs::symlink_metadata(path)?;
    #[cfg(windows)] { use std::os::windows::fs::MetadataExt; if meta.file_attributes() & 0x400 != 0 { return Err(denied()); } }
    if meta.file_type().is_symlink() || (directory && !meta.is_dir()) || (!directory && !meta.is_file()) { return Err(denied()); }
    Ok(meta)
}
impl ManagedDirectory {
    pub(crate) fn metadata(&self,path:&Path)->io::Result<Metadata>{self.scope(path)?;plain(path,false)}
    pub(crate) fn native_file<T>(&self,path:&Path,operation:impl FnOnce(&Path)->Result<T,String>)->Result<T,String>{
        self.metadata(path).map_err(|_|"Native file scope unavailable".to_string())?;
        let result=operation(path)?;
        self.check().map_err(|_|"Native file scope expired".to_string())?;
        Ok(result)
    }
    pub(super) fn issued(root: PathBuf, provider: Weak<AtomicBool>) -> Self {
        Self { root, provider, dependencies:Vec::new(),  }
    }
    pub(crate) fn root(&self)->&Path{&self.root}
    pub(crate) fn bound_to(&self,lease:Weak<AtomicBool>)->Self{let mut scope=self.clone();scope.dependencies.push(lease);scope}
    pub(crate) fn check(&self)->io::Result<()>{
        if !self.provider.upgrade().is_some_and(|v|v.load(Ordering::Acquire)) || self.dependencies.iter().any(|v|!v.upgrade().is_some_and(|v|v.load(Ordering::Acquire))){return Err(denied());}
        Ok(())
    }
    fn scope(&self, path: &Path) -> io::Result<()> {
        self.check()?;
        if !self.root.is_absolute() || !path.starts_with(&self.root) || path.components().any(|part| matches!(part, Component::ParentDir | Component::CurDir)) { return Err(denied()); }
        plain(self.root.parent().ok_or_else(denied)?, true)?;
        let mut current = self.root.clone();
        if current.exists() { plain(&current, true)?; }
        let relative = path.strip_prefix(&self.root).map_err(|_| denied())?;
        let parts: Vec<_> = relative.components().collect();
        for part in parts.iter().take(parts.len().saturating_sub(1)) { current.push(part); plain(&current, true)?; }
        Ok(())
    }
    pub(crate) fn ensure_directory(&self, path: &Path) -> io::Result<()> {
        if path==self.root {
            self.check()?;
            if !path.is_absolute() || path.components().any(|part|matches!(part,Component::ParentDir|Component::CurDir)){return Err(denied());}
            let ancestors:Vec<_>=path.ancestors().collect();
            for ancestor in ancestors.into_iter().rev(){
                if ancestor.as_os_str().is_empty(){continue;}
                self.check()?;
                match fs::symlink_metadata(ancestor){
                    Ok(_)=>{},
                    Err(error) if error.kind()==io::ErrorKind::NotFound=>{match fs::create_dir(ancestor){Ok(())=>{},Err(error) if error.kind()==io::ErrorKind::AlreadyExists=>{},Err(error)=>return Err(error)}},
                    Err(error)=>return Err(error),
                }
                plain(ancestor,true)?;
            }
        }
        self.scope(path)?;
        match fs::create_dir(path) { Ok(()) => {}, Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}, Err(error) => return Err(error) }
        plain(path, true)?; Ok(())
    }

    pub(crate) fn read_dir(&self, path: &Path) -> io::Result<ReadDir> { self.scope(path)?; plain(path, true)?; fs::read_dir(path) }
    pub(crate) fn inspect(&self,path:&Path)->io::Result<Metadata>{self.scope(path)?;fs::symlink_metadata(path)}
    pub(crate) fn create_directory_new(&self,path:&Path)->io::Result<()>{self.scope(path)?;fs::create_dir(path)}
    pub(crate) fn remove_directory(&self,path:&Path)->io::Result<()>{self.scope(path)?;plain(path,true)?;fs::remove_dir(path)}
    pub(crate) fn open_rw(&self,path:&Path,create:bool,exclusive:bool)->io::Result<ManagedFile>{
        self.scope(path)?;
        match fs::symlink_metadata(path){Ok(_)=>{plain(path,false)?;},Err(error) if error.kind()==io::ErrorKind::NotFound && create=>{},Err(error)=>return Err(error)}
        let mut options=OpenOptions::new();options.read(true).write(true).create(create).create_new(exclusive);
        #[cfg(unix)]{use std::os::unix::fs::OpenOptionsExt;options.mode(0o600);}
        Ok(ManagedFile{file:options.open(path)?,directory:self.clone()})
    }
    pub(crate) fn canonicalize(&self,path:&Path)->io::Result<PathBuf>{self.scope(path)?;let metadata=fs::symlink_metadata(path)?;plain(path,metadata.is_dir())?;fs::canonicalize(path)}
    pub(crate) fn walk_entries(&self,mut visit:impl FnMut(&Path,&Metadata)->Result<(),String>)->Result<(),String>{
        let mut pending=vec![self.root.clone()];
        while let Some(path)=pending.pop(){
            let metadata=self.inspect(&path).map_err(|error|error.to_string())?;visit(&path,&metadata)?;
            if metadata.is_dir(){for entry in self.read_dir(&path).map_err(|error|error.to_string())?{pending.push(entry.map_err(|error|error.to_string())?.path());}}
        }
        Ok(())
    }
    pub(crate) fn walk_files(&self,mut visit:impl FnMut(&Path)->Result<(),String>)->Result<(),String>{
        let mut pending=vec![self.root.clone()];
        while let Some(directory)=pending.pop(){
            self.check().map_err(|error|error.to_string())?;
            let Ok(entries)=self.read_dir(&directory) else{continue;};
            for entry in entries.filter_map(Result::ok){
                self.check().map_err(|error|error.to_string())?;
                let path=entry.path();
                if self.metadata(&path).is_ok(){visit(&path)?;}
                else if self.scope(&path).is_ok() && plain(&path,true).is_ok(){pending.push(path);}
            }
        }
        Ok(())
    }
    pub(crate) fn exists(&self, path: &Path) -> io::Result<bool> {
        self.scope(path)?;
        match fs::symlink_metadata(path) { Ok(_) => { plain(path, false)?; Ok(true) }, Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false), Err(error) => Err(error) }
    }
    pub(crate) fn open(&self, path: &Path) -> io::Result<ManagedFile> {
        self.metadata(path)?; Ok(ManagedFile { file: File::open(path)?, directory: self.clone() })
    }
    pub(crate) fn create_new(&self, path: &Path) -> io::Result<ManagedFile> {
        self.scope(path)?;
        let mut options=OpenOptions::new();options.write(true).create_new(true);
        #[cfg(unix)] { use std::os::unix::fs::OpenOptionsExt;options.mode(0o600); }
        Ok(ManagedFile { file: options.open(path)?, directory: self.clone() })
    }
    pub(crate) fn sync_directory(&self)->io::Result<()>{self.scope(&self.root)?;plain(&self.root,true)?;#[cfg(unix)]{File::open(&self.root)?.sync_all()?;}Ok(())}
    pub(crate) fn open_append(&self, path: &Path) -> io::Result<ManagedFile> {
        self.metadata(path)?;
        let mut file=OpenOptions::new().read(true).write(true).open(path)?;
        file.seek(SeekFrom::End(0))?;
        Ok(ManagedFile { file, directory: self.clone() })
    }
    pub(crate) fn replace(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.metadata(from)?; self.scope(to)?;
        let exists=self.exists(to)?;
        if exists { self.metadata(to)?; }
        #[cfg(windows)] {
            use std::os::windows::ffi::OsStrExt;
            let source:Vec<u16>=from.as_os_str().encode_wide().chain(Some(0)).collect();
            let target:Vec<u16>=to.as_os_str().encode_wide().chain(Some(0)).collect();
            let result=unsafe{if exists{windows_sys::Win32::Storage::FileSystem::ReplaceFileW(target.as_ptr(),source.as_ptr(),std::ptr::null(),0,std::ptr::null_mut(),std::ptr::null_mut())}else{windows_sys::Win32::Storage::FileSystem::MoveFileExW(source.as_ptr(),target.as_ptr(),0)}};
            if result==0{Err(io::Error::last_os_error())}else{Ok(())}
        }
        #[cfg(not(windows))] { fs::rename(from, to) }
    }
    pub(crate) fn publish_new(&self,from:&Path,to:&Path)->io::Result<()>{
        self.metadata(from)?;self.scope(to)?;
        #[cfg(windows)] {
            use std::os::windows::ffi::OsStrExt;
            let from:Vec<u16>=from.as_os_str().encode_wide().chain(Some(0)).collect();
            let to:Vec<u16>=to.as_os_str().encode_wide().chain(Some(0)).collect();
            // No REPLACE_EXISTING and no cross-volume copy: publish without overwriting.
            if unsafe{windows_sys::Win32::Storage::FileSystem::MoveFileExW(from.as_ptr(),to.as_ptr(),0)}==0{Err(io::Error::last_os_error())}else{Ok(())}
        }
        #[cfg(not(windows))] { fs::hard_link(from,to) }
    }
    pub(crate) fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        let metadata=self.inspect(from)?;plain(from,metadata.is_dir())?;self.scope(to)?;
        if self.exists(to)? { return Err(io::Error::new(io::ErrorKind::AlreadyExists, "Destination exists")); }
        #[cfg(windows)]{
            use std::os::windows::ffi::OsStrExt;
            // Plugin buckets add a SHA-256 directory and UUID filenames. MoveFileExW
            // needs an extended path when this exceeds the Windows MAX_PATH limit.
            fn wide(path: &Path) -> io::Result<Vec<u16>> {
                let mut value: Vec<u16> = path.as_os_str().encode_wide().collect();
                if value.len() >= 260 {
                    let parent = fs::canonicalize(path.parent().ok_or_else(denied)?)?;
                    value = parent.join(path.file_name().ok_or_else(denied)?).as_os_str().encode_wide().collect();
                }
                value.push(0);
                Ok(value)
            }
            let source = wide(from)?;
            let target = wide(to)?;
            return if unsafe{windows_sys::Win32::Storage::FileSystem::MoveFileExW(source.as_ptr(),target.as_ptr(),0)}==0{Err(io::Error::last_os_error())}else{Ok(())};
        }
        #[cfg(not(windows))]
        fs::rename(from, to)
    }
    pub(crate) fn remove_tree(&self,path:&Path)->io::Result<()>{
        self.scope(path)?;plain(path,true)?;
        for entry in fs::read_dir(path)?{
            let child=entry?.path();let metadata=self.inspect(&child)?;
            if metadata.is_dir(){plain(&child,true)?;self.remove_tree(&child)?;}else{self.remove_file(&child)?;}
        }
        self.remove_directory(path)
    }
    pub(crate) fn remove_file(&self, path: &Path) -> io::Result<()> { self.metadata(path)?; fs::remove_file(path) }
    pub(crate) fn cleanup_staging(&self, path: &Path) -> io::Result<()> {
        // A revoked provider still allows closing its already-issued staging resource.
        // This capability cannot delete a committed blob or any path outside its root.
        if !path.starts_with(&self.root) || path.components().any(|part| matches!(part, Component::ParentDir | Component::CurDir)) || path.extension().and_then(|value|value.to_str()) != Some("part") { return Err(denied()); }
        let parent = path.parent().ok_or_else(denied)?;
        let mut current = self.root.clone(); plain(&current, true)?;
        for part in parent.strip_prefix(&self.root).map_err(|_|denied())?.components() { current.push(part); plain(&current, true)?; }
        plain(path, false)?; fs::remove_file(path)
    }
    
}
impl ManagedFile {
    pub(crate) fn try_lock_shared(&self)->io::Result<()>{self.directory.check()?;self.file.try_lock_shared().map_err(io::Error::other)}
    pub(crate) fn try_lock(&self)->io::Result<()>{self.directory.check()?;self.file.try_lock().map_err(io::Error::other)}
    pub(crate) fn set_permissions(&self,permissions:std::fs::Permissions)->io::Result<()>{self.directory.check()?;self.file.set_permissions(permissions)}
    pub(crate) fn len(&self) -> io::Result<u64> { self.directory.check()?; Ok(self.file.metadata()?.len()) }
    pub(crate) fn sync_all(&self) -> io::Result<()> { self.directory.check()?; self.file.sync_all() }
    pub(crate) fn set_len(&mut self, len:u64) -> io::Result<()> { self.directory.check()?; self.file.set_len(len)?;self.file.seek(SeekFrom::End(0))?;Ok(()) }
}
impl Read for ManagedFile { fn read(&mut self, data: &mut [u8]) -> io::Result<usize> { self.directory.check()?; self.file.read(data) } }
impl Write for ManagedFile {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        self.directory.check()?;
        
        self.file.write(data)
    }
    fn flush(&mut self) -> io::Result<()> { self.directory.check()?; self.file.flush() }
}
impl Seek for ManagedFile { fn seek(&mut self, position: SeekFrom) -> io::Result<u64> { self.directory.check()?; self.file.seek(position) } }
