//! Recover only transactions whose bounded metadata identifies the exact owned blob.
use super::{Info,MAX_FILE,MAX_FILES,id,io};
use crate::{models::plugin_host::{HostError,Result},plugin_host::file_operations::ManagedDirectory};
use std::{io::Read,path::Path};

pub(super) fn recover(files:&ManagedDirectory,folder:&Path,category:&str,check:&dyn Fn()->Result<()>)->Result<()>{
    for (index,entry) in files.read_dir(folder).map_err(io)?.enumerate(){
        check()?;
        if index>MAX_FILES*4{return Err(HostError::invalid("File recovery directory exceeds its entry limit"));}
        let path=entry.map_err(io)?.path();
        let extension=path.extension().and_then(|value|value.to_str()).unwrap_or("");
        if !matches!(extension,"meta-part"|"delete-part"){continue;}
        let Some(name)=path.file_stem().and_then(|value|value.to_str()).filter(|name|id(name).is_ok()) else{continue;};
        // Unknown, malformed, oversized or conflicting records are preserved.
        let mut bytes=Vec::new();
        let Ok(file)=files.open(&path) else{continue;};
        file.take(4097).read_to_end(&mut bytes).map_err(io)?;
        if bytes.len()>4096{continue;}
        let Ok(info)=serde_json::from_slice::<Info>(&bytes) else{continue;};
        if info.id!=name || info.area!=category || info.size>MAX_FILE || info.name.is_empty() || info.name.chars().count()>255 || info.name.contains(['/', '\\', '\0']){continue;}
        let marker=folder.join(format!("{name}.json"));
        if files.exists(&marker).map_err(io)?{continue;}
        let blob=folder.join(format!("{name}.blob"));
        let exists=files.exists(&blob).map_err(io)?;
        if exists{
            if files.metadata(&blob).map_err(io)?.len()!=info.size{continue;}
            check()?;files.publish_new(&path,&marker).map_err(io)?;
        }else if extension=="delete-part"{
            check()?;files.remove_file(&path).map_err(io)?;
        }
    }
    Ok(())
}
