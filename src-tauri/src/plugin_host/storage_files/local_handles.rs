use super::TaskFiles;
use super::super::file_operations::ManagedFile;
use std::{io::{self,Read,Write,Seek,SeekFrom},path::{Path,PathBuf}};
pub(crate) struct LocalFile{file:ManagedFile,_scope:TaskFiles}
impl LocalFile{
    pub(crate) fn read(path:impl AsRef<Path>)->io::Result<Self>{let path=path.as_ref();let scope=TaskFiles::read_scope(path.parent().ok_or(io::ErrorKind::InvalidInput)?.to_path_buf())?;let file=scope.open(path)?;Ok(Self{file,_scope:scope})}
    pub(crate) fn create(path:impl AsRef<Path>)->io::Result<Self>{let mut file=Self::open(path,true,false)?;file.file.set_len(0)?;Ok(file)}
    pub(crate) fn open(path:impl AsRef<Path>,create:bool,exclusive:bool)->io::Result<Self>{
        let path=path.as_ref();let scope=TaskFiles::read_scope(path.parent().ok_or(io::ErrorKind::InvalidInput)?.to_path_buf())?;
        let file=scope.open_rw(path,create,exclusive)?;Ok(Self{file,_scope:scope})
    }

    pub(crate) fn sync_all(&self)->io::Result<()>{self.file.sync_all()}
    pub(crate) fn try_lock(&self)->io::Result<()>{self.file.try_lock()}
}
impl Read for LocalFile{fn read(&mut self,data:&mut[u8])->io::Result<usize>{self.file.read(data)}}
impl Write for LocalFile{fn write(&mut self,data:&[u8])->io::Result<usize>{self.file.write(data)}fn flush(&mut self)->io::Result<()>{self.file.flush()}}
impl Seek for LocalFile{fn seek(&mut self,position:SeekFrom)->io::Result<u64>{self.file.seek(position)}}
pub(crate) struct LocalEntry{path:PathBuf}
impl LocalEntry{pub(crate) fn file_type(&self)->io::Result<std::fs::FileType>{self.metadata().map(|metadata|metadata.file_type())}}
impl LocalEntry{pub(crate) fn path(&self)->PathBuf{self.path.clone()}pub(crate) fn file_name(&self)->std::ffi::OsString{self.path.file_name().unwrap_or_default().to_os_string()}pub(crate) fn metadata(&self)->io::Result<std::fs::Metadata>{super::local::symlink_metadata(&self.path)}}
pub(crate) struct LocalEntries{entries:std::fs::ReadDir,_scope:TaskFiles}
impl LocalEntries{pub(crate) fn open(path:impl AsRef<Path>)->io::Result<Self>{let path=path.as_ref();let scope=TaskFiles::read_scope(path.to_path_buf())?;let entries=scope.entries(path)?;Ok(Self{entries,_scope:scope})}}
impl Iterator for LocalEntries{type Item=io::Result<LocalEntry>;fn next(&mut self)->Option<Self::Item>{self.entries.next().map(|entry|entry.map(|entry|LocalEntry{path:entry.path()}))}}
