use super::spec::{absolute, invalid, Fault, Result};
use crate::plugin_host::storage_files::TaskFiles;
use std::{collections::BTreeMap, path::{Path,PathBuf}};

fn not_found() -> Fault { Fault { reason:"executable-not-found",message:"Executable is unavailable in the supplied environment" } }
pub(super) fn resolve(command:&str,env:&BTreeMap<String,String>) -> Result<PathBuf> {
    let windows=cfg!(windows);
    if command.is_empty() || command.contains('\0') { return Err(invalid("Invalid executable")); }
    let absolute=absolute(command,windows);
    if !absolute && (command.contains('/') || (windows && command.contains(['\\',':']))) {
        return Err(invalid("Executable must be absolute or a bare name"));
    }
    let variable=|name:&str|env.iter().find(|(key,_)|if windows {key.eq_ignore_ascii_case(name)} else {key.as_str()==name}).map(|(_,value)|value.as_str());
    let mut candidates=Vec::new();
    if absolute { candidates.push(PathBuf::from(command)); }
    else {
        let path=variable("PATH").ok_or_else(not_found)?;
        let extensions:Vec<String>=if windows && Path::new(command).extension().is_none() {
            variable("PATHEXT").unwrap_or(".COM;.EXE;.BAT;.CMD").split(';')
                .filter(|extension|extension.eq_ignore_ascii_case(".exe") || extension.eq_ignore_ascii_case(".com"))
                .map(str::to_owned).collect()
        } else {vec![String::new()]};
        for directory in std::env::split_paths(path) {
            // Relative PATH entries are anchored to the host cwd, never the target cwd.
            let directory=if directory.is_absolute() {directory} else {std::env::current_dir().map_err(|_|not_found())?.join(directory)};
            for extension in &extensions { candidates.push(directory.join(format!("{command}{extension}"))); }
        }
    }
    for candidate in candidates {
        if windows && !candidate.extension().and_then(|v|v.to_str()).is_some_and(|v|v.eq_ignore_ascii_case("exe") || v.eq_ignore_ascii_case("com")) {continue;}
        let Some(parent)=candidate.parent() else{continue;};
        let Ok(files)=TaskFiles::read_scope(parent.to_path_buf()) else{continue;};
        let Ok(metadata)=files.metadata(&candidate) else{continue;};
        let Ok(canonical)=files.canonicalize(&candidate) else{continue;};
        if !metadata.is_file() {continue;}
        #[cfg(unix)] {
            use std::os::unix::fs::PermissionsExt;
            if metadata.permissions().mode()&0o111==0 {continue;}
        }
        return Ok(canonical);
    }
    Err(not_found())
}



























