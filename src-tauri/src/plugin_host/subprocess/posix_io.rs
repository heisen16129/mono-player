// Native pipes are not regular files; regular process metadata uses TaskFiles.
use super::{failure,Fault,OutputPolicy,Result};
use std::{fs::File,io::{Read,Write},os::fd::{AsRawFd,FromRawFd},time::Duration};
pub(super) struct Pipe{pub child:File,pub parent:Option<File>}
pub(super) fn errno()->i32 {unsafe{
    #[cfg(target_os="linux")] { *libc::__errno_location() }
    #[cfg(target_os="macos")] { *libc::__error() }
}}
fn owned(fd:i32)->Result<File>{
    if fd<0{return Err(failure("Cannot open process descriptor"));}
    let original=unsafe{File::from_raw_fd(fd)};
    let high=unsafe{libc::fcntl(fd,libc::F_DUPFD_CLOEXEC,10)};
    drop(original);if high<0{Err(failure("Cannot protect process descriptor"))}else{Ok(unsafe{File::from_raw_fd(high)})}
}
pub(super) fn pair()->Result<(File,File)>{
    let mut fd=[-1;2];
    #[cfg(target_os="linux")]
    let result=unsafe{libc::pipe2(fd.as_mut_ptr(),libc::O_CLOEXEC)};
    #[cfg(target_os="macos")]
    let result=unsafe{libc::pipe(fd.as_mut_ptr())};
    if result<0{return Err(failure("Cannot create process pipe"));}
    let left=owned(fd[0]);let right=owned(fd[1]);Ok((left?,right?))
}
pub(super) fn nonblocking(file:&File)->Result<()> {
    let fd=file.as_raw_fd();let flags=unsafe{libc::fcntl(fd,libc::F_GETFL)};
    if flags<0 || unsafe{libc::fcntl(fd,libc::F_SETFL,flags|libc::O_NONBLOCK)}<0{Err(failure("Cannot configure process pipe"))}else{Ok(())}
}
pub(super) fn pipe(input:bool)->Result<Pipe>{
    let(read,write)=pair()?;let(child,parent)=if input{(read,write)}else{(write,read)};nonblocking(&parent)?;
    Ok(Pipe{child,parent:Some(parent)})
}
pub(super) fn null(input:bool)->Result<Pipe>{
    let fd=unsafe{libc::open(c"/dev/null".as_ptr(),if input{libc::O_RDONLY}else{libc::O_WRONLY}|libc::O_CLOEXEC)};
    Ok(Pipe{child:owned(fd)?,parent:None})
}
pub(super) fn output(policy:&OutputPolicy,fd:i32)->Result<Pipe>{match policy{
    OutputPolicy::Collect{..}=>pipe(false),OutputPolicy::Ignore{}=>null(false),OutputPolicy::Inherit{}=>{
        let copy=unsafe{libc::fcntl(fd,libc::F_DUPFD_CLOEXEC,10)};
        if copy<0{return Err(Fault{reason:"inherit-unavailable",message:"Host standard descriptor is unavailable"});}
        Ok(Pipe{child:unsafe{File::from_raw_fd(copy)},parent:None})
    }
}}
pub(in super::super) fn read_available(file:&mut File)->Result<Option<Vec<u8>>>{
    let mut bytes=vec![0;16384];match file.read(&mut bytes){
        Ok(0)=>Ok(None),Ok(size)=>{bytes.truncate(size);Ok(Some(bytes))},
        Err(error) if matches!(error.kind(),std::io::ErrorKind::WouldBlock|std::io::ErrorKind::Interrupted)=>Ok(Some(Vec::new())),
        Err(_)=>Err(failure("Cannot read process pipe")),
    }
}
pub(in super::super) fn write_available(file:&mut File,bytes:&[u8])->Result<usize>{match file.write(bytes){
    Ok(size)=>Ok(size),Err(error) if matches!(error.kind(),std::io::ErrorKind::WouldBlock|std::io::ErrorKind::Interrupted)=>Ok(0),
    Err(_)=>Err(Fault{reason:"stdin-closed",message:"Process input pipe is closed"}),
}}
pub(super) fn report(file:&mut File,allowed:&impl Fn()->Result<()>)->Result<Option<u8>> {
    loop{allowed()?;let mut byte=[0];match file.read(&mut byte){
        Ok(0)=>return Ok(None),Ok(_)=>return Ok(Some(byte[0])),
        Err(error) if matches!(error.kind(),std::io::ErrorKind::WouldBlock|std::io::ErrorKind::Interrupted)=>std::thread::sleep(Duration::from_millis(1)),
        Err(_)=>return Err(failure("Cannot read startup acknowledgement")),
    }}
}
