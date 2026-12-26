//! Common address, identity, and length-prefixed framing for both roles.
#[cfg(any(test, feature = "client"))]
pub mod client;
#[cfg(any(test, feature = "server"))]
pub mod server;

use std::{ffi::c_void, io, mem, ptr};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use windows_sys::Win32::{
    Foundation::{CloseHandle, LocalFree},
    Security::{Authorization::ConvertSidToStringSidW,
        GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER},
    System::Threading::{GetCurrentProcess, OpenProcessToken},
};

const MAX_FRAME: usize = 8 * 1024 * 1024;

pub fn disconnected(error: &io::Error) -> bool {
    use windows_sys::Win32::Foundation::{ERROR_BROKEN_PIPE, ERROR_NO_DATA, ERROR_PIPE_NOT_CONNECTED};
    error.kind() == io::ErrorKind::BrokenPipe
        || error.raw_os_error().is_some_and(|code|
            matches!(code as u32, ERROR_BROKEN_PIPE | ERROR_NO_DATA | ERROR_PIPE_NOT_CONNECTED))
}

struct LocalAllocation(*mut c_void);
impl Drop for LocalAllocation {
    fn drop(&mut self) { unsafe { LocalFree(self.0); } }
}

pub fn user_sid() -> io::Result<String> {
    unsafe {
        let mut token = ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return Err(io::Error::last_os_error());
        }
        let mut size = 0;
        GetTokenInformation(token, TokenUser, ptr::null_mut(), 0, &mut size);
        let mut buffer = vec![0usize; (size as usize).div_ceil(mem::size_of::<usize>())];
        let read = GetTokenInformation(token, TokenUser, buffer.as_mut_ptr().cast(), size, &mut size);
        let error = io::Error::last_os_error();
        CloseHandle(token);
        if read == 0 { return Err(error); }
        let user = &*buffer.as_ptr().cast::<TOKEN_USER>();
        let mut sid = ptr::null_mut();
        if ConvertSidToStringSidW(user.User.Sid, &mut sid) == 0 {
            return Err(io::Error::last_os_error());
        }
        let _allocation = LocalAllocation(sid.cast());
        let len = (0..).take_while(|offset| *sid.add(*offset) != 0).count();
        Ok(String::from_utf16_lossy(std::slice::from_raw_parts(sid, len)))
    }
}

pub async fn read<T: serde::de::DeserializeOwned>(stream: &mut (impl AsyncRead + Unpin)) -> io::Result<T> {read_limit(stream,MAX_FRAME).await}
pub async fn read_desktop<T:serde::de::DeserializeOwned>(stream:&mut(impl AsyncRead+Unpin))->io::Result<T>{read_limit(stream,96*1024*1024).await}
async fn read_limit<T:serde::de::DeserializeOwned>(stream:&mut(impl AsyncRead+Unpin),limit:usize)->io::Result<T>{
    let size = stream.read_u32().await? as usize;
    if size > limit { return Err(io::Error::new(io::ErrorKind::InvalidData, "Local IPC frame too large")); }
    let mut buffer = vec![0; size];
    stream.read_exact(&mut buffer).await?;
    serde_json::from_slice(&buffer).map_err(io::Error::other)
}

pub async fn write<T: serde::Serialize>(stream: &mut (impl AsyncWrite + Unpin), frame: &T) -> io::Result<()> {write_limit(stream,frame,MAX_FRAME).await}
pub async fn write_desktop<T:serde::Serialize>(stream:&mut(impl AsyncWrite+Unpin),frame:&T)->io::Result<()>{write_limit(stream,frame,96*1024*1024).await}
async fn write_limit<T:serde::Serialize>(stream:&mut(impl AsyncWrite+Unpin),frame:&T,limit:usize)->io::Result<()>{
    let encoded = serde_json::to_vec(frame).map_err(io::Error::other)?;
    if encoded.len() > limit { return Err(io::Error::new(io::ErrorKind::InvalidData, "Local IPC frame too large")); }
    stream.write_u32(encoded.len() as u32).await?;
    stream.write_all(&encoded).await?;
    stream.flush().await
}

pub fn address(sid: &str, portable: Option<&std::path::Path>) -> String {
    let base = format!(r"\\.\pipe\mono-cli-v1-{sid}");
    let Some(root) = portable else { return base; };
    use sha2::{Digest, Sha256};
    let hash = Sha256::digest(portable_key(root).as_bytes());
    format!("{base}-{:x}", hash)
}

// All native clients must hash the same directory identity, not the spelling
// of the supplied path. Windows treats slash direction and verbatim paths as
// equivalent. In debug the frontend and Host had used different spellings.
fn portable_key(root: &std::path::Path) -> String {
    let canonical = std::fs::canonicalize(root).unwrap_or_else(|_| {
        std::path::absolute(root).unwrap_or_else(|_| root.to_owned())
    });
    let path = canonical.to_string_lossy().replace('/', "\\");
    let normalized = if let Some(unc) = path.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else {
        path.strip_prefix(r"\\?\").unwrap_or(&path).to_owned()
    };
    normalized.to_lowercase()
}
