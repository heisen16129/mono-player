use std::{ffi::c_void, io, mem, ptr, time::Duration};
use tokio::{io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt}, net::windows::named_pipe::{ClientOptions, NamedPipeServer, ServerOptions}};
use windows_sys::Win32::{
    Foundation::{CloseHandle, LocalFree},
    Security::{Authorization::{ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW},
        GetTokenInformation, TokenUser, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER},
    System::Threading::{GetCurrentProcess, OpenProcessToken},
};

const MAX_FRAME: usize = 8 * 1024 * 1024;

pub(super) fn disconnected(error: &io::Error) -> bool {
    use windows_sys::Win32::Foundation::{ERROR_BROKEN_PIPE, ERROR_NO_DATA, ERROR_PIPE_NOT_CONNECTED};
    error.kind() == io::ErrorKind::BrokenPipe
        || error.raw_os_error().is_some_and(|code|
            matches!(code as u32, ERROR_BROKEN_PIPE | ERROR_NO_DATA | ERROR_PIPE_NOT_CONNECTED))
}

struct LocalAllocation(*mut c_void);
impl Drop for LocalAllocation {
    fn drop(&mut self) { unsafe { LocalFree(self.0); } }
}

pub(super) fn user_sid() -> io::Result<String> {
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

pub(super) fn server(name: &str, sid: &str, first: bool) -> io::Result<NamedPipeServer> {
    let sddl: Vec<u16> = format!("D:P(A;;GA;;;{sid})").encode_utf16().chain(Some(0)).collect();
    let mut descriptor = ptr::null_mut();
    unsafe {
        if ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), 1, &mut descriptor, ptr::null_mut()) == 0 {
            return Err(io::Error::last_os_error());
        }
        let _allocation = LocalAllocation(descriptor);
        let mut attributes = SECURITY_ATTRIBUTES {
            nLength: mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor,
            bInheritHandle: 0,
        };
        ServerOptions::new().first_pipe_instance(first).reject_remote_clients(true)
            .create_with_security_attributes_raw(name, (&mut attributes as *mut SECURITY_ATTRIBUTES).cast())
    }
}

pub(super) async fn connect(name: &str) -> io::Result<tokio::net::windows::named_pipe::NamedPipeClient> {
    for _ in 0..20 {
        match ClientOptions::new().open(name) {
            Ok(client) => return Ok(client),
            Err(error) if error.raw_os_error() == Some(231) => tokio::time::sleep(Duration::from_millis(50)).await,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(io::ErrorKind::TimedOut, "Mono CLI is busy"))
}

pub(super) async fn read<T: serde::de::DeserializeOwned>(stream: &mut (impl AsyncRead + Unpin)) -> io::Result<T> {
    let size = stream.read_u32().await? as usize;
    if size > MAX_FRAME { return Err(io::Error::new(io::ErrorKind::InvalidData, "CLI frame too large")); }
    let mut buffer = vec![0; size];
    stream.read_exact(&mut buffer).await?;
    serde_json::from_slice(&buffer).map_err(io::Error::other)
}

pub(super) async fn write<T: serde::Serialize>(stream: &mut (impl AsyncWrite + Unpin), frame: &T) -> io::Result<()> {
    let encoded = serde_json::to_vec(frame).map_err(io::Error::other)?;
    if encoded.len() > MAX_FRAME { return Err(io::Error::new(io::ErrorKind::InvalidData, "CLI frame too large")); }
    stream.write_u32(encoded.len() as u32).await?;
    stream.write_all(&encoded).await?;
    stream.flush().await
}

pub(super) fn address(sid: &str) -> String {
    let base = format!(r"\\.\pipe\mono-cli-v1-{sid}");
    let Some(root) = crate::paths::portable() else { return base; };
    use sha2::{Digest, Sha256};
    let hash = Sha256::digest(root.to_string_lossy().to_lowercase().as_bytes());
    format!("{base}-{:x}", hash)
}
