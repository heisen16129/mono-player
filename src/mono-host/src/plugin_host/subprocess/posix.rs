// POSIX process primitives. After fork the child only uses async-signal-safe
// system calls over memory prepared by the parent; it never runs Rust callbacks.
use super::{spec::{Fault,InputMode,OutputPolicy,Result,SpawnSpec},Exit};
#[path="posix_io.rs"]
mod io;
#[path="posix_tree.rs"]
mod tree;
pub(super) use io::{read_available,write_available};
use std::{collections::BTreeMap,ffi::CString,fs::File,os::fd::AsRawFd,path::Path,sync::Mutex};

fn failure(message:&'static str)->Fault{Fault{reason:"spawn-failed",message}}
pub(super) struct Process {
    pub pid:u32,
    pub stdin:Option<File>,pub stdout:Option<File>,pub stderr:Option<File>,
    exit:Mutex<Option<Exit>>,tree:Mutex<tree::Tree>,reaped:bool,
}
impl Process {
    pub(super) fn spawn_worker(executable:&Path,spec:&SpawnSpec,environment:&BTreeMap<String,String>,_plugin_memory_mib:Option<(usize,usize)>,allowed:impl Fn()->Result<()>)->Result<Self>{Self::spawn(executable,spec,environment,allowed)}
    pub(super) fn spawn(executable:&Path,spec:&SpawnSpec,environment:&BTreeMap<String,String>,allowed:impl Fn()->Result<()>)->Result<Self>{
        use std::os::unix::ffi::OsStrExt;
        let executable=CString::new(executable.as_os_str().as_bytes()).map_err(|_|failure("Invalid executable"))?;
        let cwd=CString::new(spec.cwd.as_bytes()).map_err(|_|failure("Invalid working directory"))?;
        let mut args=vec![executable.clone()];
        for arg in &spec.args {args.push(CString::new(arg.as_bytes()).map_err(|_|failure("Invalid process argument"))?);}
        let env=environment.iter().map(|(key,value)|CString::new(format!("{key}={value}")).map_err(|_|failure("Invalid process environment"))).collect::<Result<Vec<_>>>()?;
        let argv=args.iter().map(|arg|arg.as_ptr()).chain(Some(std::ptr::null())).collect::<Vec<_>>();
        let envp=env.iter().map(|item|item.as_ptr()).chain(Some(std::ptr::null())).collect::<Vec<_>>();
        let mut input=match spec.stdin{InputMode::Pipe=>io::pipe(true)?,InputMode::Ignore=>io::null(true)?};
        let mut stdout=io::output(&spec.stdout,libc::STDOUT_FILENO)?;
        let mut stderr=io::output(&spec.stderr,libc::STDERR_FILENO)?;
        let (gate_read,mut gate_write)=io::pair()?;let (mut report_read,report_write)=io::pair()?;
        io::nonblocking(&report_read)?;
        let descriptors=[input.child.as_raw_fd(),stdout.child.as_raw_fd(),stderr.child.as_raw_fd(),gate_read.as_raw_fd(),report_write.as_raw_fd()];
        let max_fd=unsafe{libc::sysconf(libc::_SC_OPEN_MAX)};if max_fd<0{return Err(failure("Cannot inspect file descriptor limit"));}
        allowed()?;
        let pid=unsafe{libc::fork()};if pid<0{return Err(failure("Cannot fork process"));}
        if pid==0 {unsafe{child(descriptors,max_fd,&cwd,&executable,&argv,&envp)}}
        drop(input.child);drop(stdout.child);drop(stderr.child);drop(gate_read);drop(report_write);
        let mut process=Self{pid:pid as u32,stdin:input.parent.take(),stdout:stdout.parent.take(),stderr:stderr.parent.take(),exit:Mutex::new(None),tree:Mutex::new(tree::Tree::new(pid)),reaped:false};
        let start=(||{
            if io::report(&mut report_read,&allowed)?!=Some(b'R'){return Err(failure("Child preparation failed"));}
            allowed()?;
            use std::io::Write;gate_write.write_all(b"G").map_err(|_|failure("Cannot release process startup gate"))?;drop(gate_write);
            if io::report(&mut report_read,&allowed)?.is_some(){return Err(failure("execve failed"));}
            allowed()?;Ok(())
        })();
        if let Err(error)=start {
            let _=process.kill();
            // This runs on the registered creation task, never an unload thread.
            // Do not free its quota before the failed child is actually reaped.
            unsafe{loop{if libc::waitpid(pid,std::ptr::null_mut(),0)>=0 || io::errno()!=libc::EINTR{break;}}}
            process.reaped=true;return Err(error);
        }
        Ok(process)
    }
    pub(super) fn exit_status(&self)->Result<Option<Exit>> {
        let mut result=self.exit.lock().unwrap();if result.is_some(){return Ok(*result);}
        let mut info:libc::siginfo_t=unsafe{std::mem::zeroed()};
        let status=unsafe{libc::waitid(libc::P_PID,self.pid as libc::id_t,&mut info,libc::WEXITED|libc::WNOHANG|libc::WNOWAIT)};
        if status<0 {if io::errno()==libc::EINTR{return Ok(None);}return Err(failure("Cannot observe child exit"));}
        if unsafe{info.si_pid()}==0{return Ok(None);}
        let status=unsafe{info.si_status()};
        *result=Some(if info.si_code==libc::CLD_EXITED{Exit{code:Some(status as u32),signal:None}}else{Exit{code:None,signal:Some(status)}});
        // WNOWAIT keeps the leader PID reserved until the managed scope is freed.
        Ok(*result)
    }
    pub(super) fn active_processes(&self)->Result<u32>{self.tree.lock().unwrap().active()}
    pub(super) fn soft_terminate(&self)->Result<()>{self.send(libc::SIGTERM)}
    pub(super) fn kill(&self)->Result<()>{self.send(libc::SIGKILL)}
    fn send(&self,signal:i32)->Result<()> {
        let status=unsafe{libc::kill(-(self.pid as i32),signal)};
        if status==0{return Ok(());}
        if io::errno()!=libc::ESRCH{return Err(failure("Cannot signal process group"));}
        // Before the startup acknowledgement the group may not exist yet.
        if unsafe{libc::kill(self.pid as i32,signal)}==0 || io::errno()==libc::ESRCH{Ok(())}else{Err(failure("Cannot signal child"))}
    }
    pub(super) fn close_scope(&mut self){let _=self.kill();}
}

pub(super) fn blocking(file:&File,_input:bool)->Result<()> {
    let fd=file.as_raw_fd();let flags=unsafe{libc::fcntl(fd,libc::F_GETFL)};
    if flags<0 || unsafe{libc::fcntl(fd,libc::F_SETFL,flags & !libc::O_NONBLOCK)}<0{Err(failure("Cannot configure worker pipe"))}else{Ok(())}
}
impl Drop for Process {
    fn drop(&mut self){
        if self.reaped{return;}let _=self.kill();let pid=self.pid as i32;
        let status=unsafe{libc::waitpid(pid,std::ptr::null_mut(),libc::WNOHANG)};
        if status==pid || (status<0 && io::errno()!=libc::EINTR){return;}
        // A still-exiting child is reaped without adding a per-process wait to
        // the application-wide shutdown budget. Only waitpid uses this PID.
        let _=std::thread::Builder::new().name("mono-subprocess-reap".into()).spawn(move||unsafe{while libc::waitpid(pid,std::ptr::null_mut(),0)<0 && io::errno()==libc::EINTR{}});
    }
}

unsafe fn child(fd:[i32;5],max_fd:libc::c_long,cwd:&CString,executable:&CString,argv:&[*const libc::c_char],env:&[*const libc::c_char])->! {
    let fail=||{libc::write(fd[4],b"E".as_ptr().cast(),1);libc::_exit(127)};
    if libc::setpgid(0,0)<0{fail();}
    for target in 0..3 {if libc::dup2(fd[target],target as i32)<0{fail();}}
    if libc::dup2(fd[3],3)<0 || libc::dup2(fd[4],4)<0{fail();}
    if libc::fcntl(4,libc::F_SETFD,libc::FD_CLOEXEC)<0{libc::_exit(127);}
    #[cfg(target_os="linux")]
    let closed=libc::syscall(libc::SYS_close_range,5u32,u32::MAX,0u32)==0;
    #[cfg(target_os="macos")]
    let closed=false;
    if !closed {for descriptor in 5..max_fd {libc::close(descriptor as i32);}}
    if libc::chdir(cwd.as_ptr())<0{libc::write(4,b"E".as_ptr().cast(),1);libc::_exit(127);}
    for signal in [libc::SIGPIPE,libc::SIGINT,libc::SIGQUIT,libc::SIGTERM,libc::SIGHUP] {libc::signal(signal,libc::SIG_DFL);}
    let mut mask=std::mem::zeroed();libc::sigemptyset(&mut mask);libc::sigprocmask(libc::SIG_SETMASK,&mask,std::ptr::null_mut());
    if libc::write(4,b"R".as_ptr().cast(),1)!=1{libc::_exit(127);}
    let mut token=0u8;loop{let read=libc::read(3,(&mut token as *mut u8).cast(),1);if read==1{break;}if read<0 && io::errno()==libc::EINTR{continue;}libc::_exit(126);}
    libc::close(3);if token!=b'G'{libc::_exit(126);}
    libc::execve(executable.as_ptr(),argv.as_ptr(),env.as_ptr());libc::write(4,b"E".as_ptr().cast(),1);libc::_exit(127)
}




