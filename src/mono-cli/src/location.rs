//! Read-only discovery of the host data root. CLI never migrates database files.
use std::{fs::{self, OpenOptions}, io::{self, Write}, os::windows::{ffi::OsStrExt, fs::MetadataExt}, path::{Path, PathBuf}};
use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, FILE_ATTRIBUTE_REPARSE_POINT, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH};
pub(crate) type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub(crate) struct Location { pub root: PathBuf, pub portable: bool }

fn checked(path: &Path) -> io::Result<fs::Metadata> {
    let metadata = fs::symlink_metadata(path)?;
    if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(io::Error::other("Mono CLI cannot use a reparse-point data path"));
    }
    Ok(metadata)
}
fn project_root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR")).parent().and_then(Path::parent).expect("Mono repository")
}
pub(crate) fn player_executable() -> Result<PathBuf> {
    let exe = std::env::current_exe()?;
    let sibling = exe.parent().ok_or("Missing CLI directory")?.join("mono-player.exe");
    if sibling.is_file() { return Ok(sibling); }
    if cfg!(debug_assertions) {
        let development = project_root().join("src/mono-desktop/target/debug/mono-player.exe");
        if development.is_file() { return Ok(development); }
    }
    Err(format!("Mono host executable is missing: {}", sibling.display()).into())
}
pub(crate) fn locate() -> Result<Location> {
    let id="com.local.mono-player";
    let roaming = dirs::data_dir().ok_or("Cannot find application data directory")?.join(id);
    let candidate = if cfg!(debug_assertions) {
        project_root().join("data").join(id)
    } else {
        std::env::current_exe()?.parent().ok_or("Missing CLI directory")?.join("data")
    };
    let marker = candidate.join(".mono-player-v1");
    let portable = marker.try_exists()?;
    if portable && (!checked(&candidate)?.is_dir() || !checked(&marker)?.is_file()) {
        return Err("Invalid portable Mono data directory".into());
    }
    Ok(Location { root: if portable { candidate } else { roaming }, portable })
}
pub(crate) fn open_log(root: &Path) -> Result<(PathBuf, fs::File)> {
    fs::create_dir_all(root)?;
    if !checked(root)?.is_dir() { return Err("Invalid CLI log directory".into()); }
    let path=root.join("mono-cli.log");
    if path.try_exists()? && !checked(&path)?.is_file() { return Err("Invalid CLI log file".into()); }
    let file=OpenOptions::new().create(true).append(true).open(&path)?;
    Ok((path,file))
}
pub(crate) fn write_profile(root: &Path, profile: &str) -> Result<()> {
    write_client_cache(root,"cli-profile",profile.as_bytes())
}
pub(crate) fn read_client_cache(root:&Path,name:&str)->Result<Option<Vec<u8>>> {
    let target=root.join(name);
    if !target.try_exists()? { return Ok(None); }
    if !checked(root)?.is_dir() || !checked(&target)?.is_file() {return Err("Invalid CLI cache".into());}
    if checked(&target)?.len()>8*1024*1024 {return Ok(None);}
    use std::io::Read;
    let mut data=Vec::new();fs::File::open(target)?.take(8*1024*1024+1).read_to_end(&mut data)?;
    Ok((data.len()<=8*1024*1024).then_some(data))
}
pub(crate) fn write_client_cache(root:&Path,name:&str,bytes:&[u8])->Result<()> {
    if bytes.len()>8*1024*1024 {return Err("CLI cache exceeds size limit".into());}
    fs::create_dir_all(root)?;
    if !checked(root)?.is_dir() { return Err("Invalid CLI data directory".into()); }
    let target = root.join(name);
    if target.try_exists()? && !checked(&target)?.is_file() { return Err("Invalid CLI profile file".into()); }
    let temporary = root.join(format!(".{name}-{}", uuid::Uuid::new_v4()));
    let mut file = OpenOptions::new().create_new(true).write(true).open(&temporary)?;
    let result = (|| -> io::Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        let from: Vec<_> = temporary.as_os_str().encode_wide().chain(Some(0)).collect();
        let to: Vec<_> = target.as_os_str().encode_wide().chain(Some(0)).collect();
        if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    })();
    if result.is_err() { let _ = fs::remove_file(temporary); }
    result?;
    Ok(())
}


// std::process redirects the child's stdio but on Windows can also inherit
// other inheritable handles. A CLI invoked from a terminal script must not
// leave the script's stdout/stderr pipe open for the lifetime of the host.
pub(crate) struct StandardHandleGuard(Vec<windows_sys::Win32::Foundation::HANDLE>);
impl StandardHandleGuard {
    pub(crate) fn new() -> io::Result<Self> {
        use windows_sys::Win32::{Foundation::{GetHandleInformation,SetHandleInformation,HANDLE_FLAG_INHERIT,INVALID_HANDLE_VALUE},
            System::Console::{GetStdHandle,STD_INPUT_HANDLE,STD_OUTPUT_HANDLE,STD_ERROR_HANDLE}};
        let mut guard=Self(Vec::new());
        for kind in [STD_INPUT_HANDLE,STD_OUTPUT_HANDLE,STD_ERROR_HANDLE] {
            unsafe {
                let handle=GetStdHandle(kind);
                if handle.is_null()||handle==INVALID_HANDLE_VALUE||guard.0.contains(&handle) {continue;}
                let mut flags=0;
                if GetHandleInformation(handle,&mut flags)==0 {continue;}
                if flags&HANDLE_FLAG_INHERIT!=0 {
                    if SetHandleInformation(handle,HANDLE_FLAG_INHERIT,0)==0 {return Err(io::Error::last_os_error());}
                    guard.0.push(handle);
                }
            }
        }
        Ok(guard)
    }
}
impl Drop for StandardHandleGuard {
    fn drop(&mut self) {
        use windows_sys::Win32::Foundation::{SetHandleInformation,HANDLE_FLAG_INHERIT};
        for &handle in &self.0 { unsafe { SetHandleInformation(handle,HANDLE_FLAG_INHERIT,HANDLE_FLAG_INHERIT); } }
    }
}
