use super::super::file_operations::ManagedDirectory;
use std::{io::Write,path::Path};

pub(crate) enum WriteFailure<E>{Authorization(E),Filesystem}

pub(crate) fn write_unique(files:&ManagedDirectory,stem:&str,extension:&str,data:&[u8])->std::io::Result<std::path::PathBuf>{
    if stem.is_empty() || extension.is_empty() || [stem,extension].iter().any(|value|value.chars().any(|c|c.is_control() || "/\\:".contains(c)) || *value==".." || *value=="."){return Err(std::io::ErrorKind::InvalidInput.into());}
    files.ensure_directory(files.root())?;
    let (ownership,mut file)=super::staging::Staging::create(files,files.root())?;
    let staging=ownership.path();
    let result=(||{
        file.write_all(data)?;file.sync_all()?;drop(file);
        for index in 0..10000 {
            let name=if index==0{format!("{stem}.{extension}")}else{format!("{stem} ({index}).{extension}")};
            let target=files.root().join(name);
            match files.publish_new(&staging,&target){Ok(())=>return Ok(target),Err(error) if error.kind()==std::io::ErrorKind::AlreadyExists=>continue,Err(error)=>return Err(error)}
        }
        Err(std::io::ErrorKind::AlreadyExists.into())
    })();
    result
}

/// Atomic replacement for a host-authorized exact file. Temporary data is never published early.
pub(crate) fn write_named<E>(files:&ManagedDirectory,path:&Path,data:&[u8],mut check:impl FnMut()->Result<(),E>)->Result<(),WriteFailure<E>>{
    check().map_err(WriteFailure::Authorization)?;
    let parent=path.parent().ok_or(WriteFailure::Filesystem)?;
    files.ensure_directory(parent).map_err(|_|WriteFailure::Filesystem)?;
    let (ownership,mut file)=super::staging::Staging::create(files,parent).map_err(|_|WriteFailure::Filesystem)?;
    let staging=ownership.path();
    let result=(||{
        if let Ok(existing)=files.metadata(path){file.set_permissions(existing.permissions()).map_err(|_|WriteFailure::Filesystem)?;}
        file.write_all(data).map_err(|_|WriteFailure::Filesystem)?;
        file.sync_all().map_err(|_|WriteFailure::Filesystem)?;drop(file);
        check().map_err(WriteFailure::Authorization)?;
        files.replace(&staging,path).map_err(|error|{
            
            let _=error;
            WriteFailure::Filesystem
        })
    })();
    result
}
