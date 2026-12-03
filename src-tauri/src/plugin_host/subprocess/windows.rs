//! Suspended creation and handle-whitelisted Job ownership. No shell is added.
use super::spec::{Fault, InputMode, OutputPolicy, Result, SpawnSpec};
use std::{collections::BTreeMap, fs::{File, OpenOptions}, os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle}, path::Path};
use windows::{core::{PCWSTR, PWSTR}, Win32::{Foundation::*, Security::SECURITY_ATTRIBUTES, System::{JobObjects::*, Pipes::CreatePipe, Threading::*}}};
use windows::Win32::System::Console::{GetStdHandle, STD_HANDLE, STD_OUTPUT_HANDLE, STD_ERROR_HANDLE};

fn failure(message: &'static str) -> Fault { Fault { reason: "spawn-failed", message } }
fn raw(handle: &OwnedHandle) -> HANDLE { HANDLE(handle.as_raw_handle()) }
unsafe fn own(handle: HANDLE) -> OwnedHandle { OwnedHandle::from_raw_handle(handle.0) }
fn wide(value: &str) -> Vec<u16> { value.encode_utf16().chain(Some(0)).collect() }

struct Attributes { _storage: Vec<usize>, list: LPPROC_THREAD_ATTRIBUTE_LIST }
impl Attributes {
    fn new(handles: &[HANDLE]) -> Result<Self> {
        unsafe {
            let mut size=0;
            let _=InitializeProcThreadAttributeList(None,1,None,&mut size);
            if size==0 { return Err(failure("Cannot size process attributes")); }
            let mut storage=vec![0usize;size.div_ceil(std::mem::size_of::<usize>())];
            let list=LPPROC_THREAD_ATTRIBUTE_LIST(storage.as_mut_ptr().cast());
            InitializeProcThreadAttributeList(Some(list),1,None,&mut size).map_err(|_|failure("Cannot initialize process attributes"))?;
            let attributes=Self { _storage:storage,list };
            UpdateProcThreadAttribute(list,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST as usize,Some(handles.as_ptr().cast()),std::mem::size_of_val(handles),None,None)
                .map_err(|_|failure("Cannot whitelist child handles"))?;
            Ok(attributes)
        }
    }
}
impl Drop for Attributes { fn drop(&mut self) { unsafe { DeleteProcThreadAttributeList(self.list); } } }

struct Pipe { child:OwnedHandle, parent:Option<File> }
fn pipe(input: bool) -> Result<Pipe> {
    unsafe {
        let attributes=SECURITY_ATTRIBUTES { nLength:std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,lpSecurityDescriptor:std::ptr::null_mut(),bInheritHandle:true.into() };
        let (mut read,mut write)=(HANDLE::default(),HANDLE::default());
        CreatePipe(&mut read,&mut write,Some(&attributes),0).map_err(|_|failure("Cannot create process pipe"))?;
        let (read,write)=(own(read),own(write));
        let (child,parent)=if input { (read,write) } else { (write,read) };
        SetHandleInformation(raw(&parent),HANDLE_FLAG_INHERIT.0,HANDLE_FLAGS(0)).map_err(|_|failure("Cannot protect parent pipe"))?;
        if input {
            use windows::Win32::System::Pipes::{SetNamedPipeHandleState,PIPE_NOWAIT};
            SetNamedPipeHandleState(raw(&parent),Some(&PIPE_NOWAIT),None,None).map_err(|_|failure("Cannot configure nonblocking input"))?;
        }
        Ok(Pipe { child,parent:Some(File::from(parent)) })
    }
}
fn duplicate(handle:HANDLE) -> Result<OwnedHandle> {
    unsafe {
        if handle.is_invalid() { return Err(Fault { reason:"inherit-unavailable",message:"Host standard handle is unavailable" }); }
        let mut copied=HANDLE::default();
        DuplicateHandle(GetCurrentProcess(),handle,GetCurrentProcess(),&mut copied,0,true,DUPLICATE_SAME_ACCESS)
            .map_err(|_|Fault { reason:"inherit-unavailable",message:"Host standard handle cannot be inherited" })?;
        Ok(own(copied))
    }
}
fn ignored(input:bool) -> Result<Pipe> {
    let file=OpenOptions::new().read(input).write(!input).open("NUL").map_err(|_|failure("Cannot open null device"))?;
    Ok(Pipe { child:duplicate(HANDLE(file.as_raw_handle()))?,parent:None })
}
fn output(policy:&OutputPolicy, standard:STD_HANDLE) -> Result<Pipe> {
    match policy {
        OutputPolicy::Collect {..} => pipe(false),
        OutputPolicy::Ignore {} => ignored(false),
        OutputPolicy::Inherit {} => {
            let handle=unsafe { GetStdHandle(standard) }.map_err(|_|Fault { reason:"inherit-unavailable",message:"Host standard handle is unavailable" })?;
            Ok(Pipe { child:duplicate(handle)?,parent:None })
        }
    }
}

/// Windows CRT argv quoting, including empty strings, quotes and trailing slashes.
fn quoted(argument:&str) -> String {
    let mut out=String::from("\"");let mut slashes=0;
    for character in argument.chars() {
        if character=='\\' { slashes+=1;continue; }
        if character=='"' { out.push_str(&"\\".repeat(slashes*2+1)); }
        else { out.push_str(&"\\".repeat(slashes)); }
        out.push(character);slashes=0;
    }
    out.push_str(&"\\".repeat(slashes*2));out.push('"');out
}

pub(super) struct Process {
    pub pid:u32,
    process:OwnedHandle,
    job:Option<OwnedHandle>,
    pub stdin:Option<File>,
    pub stdout:Option<File>,
    pub stderr:Option<File>,
}
/// Peek before reading so disposal never waits on a pipe with no available data.
pub(super) fn read_available(file:&mut File) -> Result<Option<Vec<u8>>> {
    use std::io::Read;
    unsafe {
        let mut count=0;
        if let Err(error)=windows::Win32::System::Pipes::PeekNamedPipe(HANDLE(file.as_raw_handle()),None,0,None,Some(&mut count),None) {
            if error.code()==windows::core::HRESULT::from_win32(ERROR_BROKEN_PIPE.0) {return Ok(None);}
            return Err(failure("Cannot observe process output pipe"));
        }
        if count==0 {return Ok(Some(Vec::new()));}
        let mut bytes=vec![0u8;(count as usize).min(16_384)];
        let size=file.read(&mut bytes).map_err(|_|failure("Cannot read process output"))?;
        if size==0 {return Ok(None);}bytes.truncate(size);Ok(Some(bytes))
    }
}
pub(super) fn write_available(file:&mut File,bytes:&[u8])->Result<usize> {
    use std::io::Write;
    match file.write(bytes) {
        Ok(size)=>Ok(size),
        Err(error) if error.raw_os_error()==Some(ERROR_NO_DATA.0 as i32)=>Ok(0),
        Err(_)=>Err(Fault {reason:"stdin-closed",message:"Process input pipe is closed"}),
    }
}
impl Process {
    pub(super) fn spawn(executable:&Path,spec:&SpawnSpec,env:&BTreeMap<String,String>,before_resume:impl FnOnce()->Result<()>) -> Result<Self> {
        Self::spawn_assigned(executable,spec,env,|job,process|unsafe {AssignProcessToJobObject(job,process).map_err(|_|failure("Cannot assign suspended child to Job"))},before_resume)
    }
    fn spawn_assigned(executable:&Path,spec:&SpawnSpec,env:&BTreeMap<String,String>,assign:impl FnOnce(HANDLE,HANDLE)->Result<()>,before_resume:impl FnOnce()->Result<()>) -> Result<Self> {
        Self::spawn_profile(executable,spec,env,None,assign,before_resume)
    }
    pub(super) fn spawn_worker(executable:&Path,spec:&SpawnSpec,env:&BTreeMap<String,String>,plugin_memory_mib:Option<(usize,usize)>,before_resume:impl FnOnce()->Result<()>)->Result<Self>{
        Self::spawn_profile(executable,spec,env,plugin_memory_mib,|job,process|unsafe{AssignProcessToJobObject(job,process).map_err(|_|failure("Cannot assign suspended child to Job"))},before_resume)
    }
    fn spawn_profile(executable:&Path,spec:&SpawnSpec,env:&BTreeMap<String,String>,plugin_memory_mib:Option<(usize,usize)>,assign:impl FnOnce(HANDLE,HANDLE)->Result<()>,before_resume:impl FnOnce()->Result<()>) -> Result<Self> {
        let executable=executable.to_str().ok_or_else(||failure("Executable path is not Unicode"))?;
        let application=wide(executable);let cwd=wide(&spec.cwd);
        let mut command=wide(&std::iter::once(executable).chain(spec.args.iter().map(String::as_str)).map(quoted).collect::<Vec<_>>().join(" "));
        if command.len()>32767 { return Err(failure("Windows command line exceeds platform limit")); }
        let mut environment=Vec::<u16>::new();
        for (key,value) in env { environment.extend(format!("{key}={value}").encode_utf16());environment.push(0); }
        environment.push(0);if environment.len()==1 { environment.push(0); }
        let mut input=match spec.stdin { InputMode::Pipe=>pipe(true)?,InputMode::Ignore=>ignored(true)? };
        let mut stdout=output(&spec.stdout,STD_OUTPUT_HANDLE)?;
        let mut stderr=output(&spec.stderr,STD_ERROR_HANDLE)?;
        let handles=[raw(&input.child),raw(&stdout.child),raw(&stderr.child)];
        let attributes=Attributes::new(&handles)?;
        unsafe {
            let job=own(CreateJobObjectW(None,PCWSTR::null()).map_err(|_|failure("Cannot create process Job"))?);
            let mut limits=JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if let Some((process_mib, job_mib)) = plugin_memory_mib {
                limits.BasicLimitInformation.LimitFlags|=JOB_OBJECT_LIMIT_ACTIVE_PROCESS|JOB_OBJECT_LIMIT_PROCESS_MEMORY|JOB_OBJECT_LIMIT_JOB_MEMORY;
                limits.BasicLimitInformation.ActiveProcessLimit=8;limits.ProcessMemoryLimit=process_mib*1024*1024;limits.JobMemoryLimit=job_mib*1024*1024;
            }
            SetInformationJobObject(raw(&job),JobObjectExtendedLimitInformation,&limits as *const _ as *const _,std::mem::size_of_val(&limits) as u32)
                .map_err(|_|failure("Cannot configure process Job"))?;
            let mut startup=STARTUPINFOEXW::default();startup.StartupInfo.cb=std::mem::size_of::<STARTUPINFOEXW>() as u32;
            startup.StartupInfo.dwFlags=STARTF_USESTDHANDLES;startup.StartupInfo.hStdInput=handles[0];startup.StartupInfo.hStdOutput=handles[1];startup.StartupInfo.hStdError=handles[2];startup.lpAttributeList=attributes.list;
            let mut info=PROCESS_INFORMATION::default();
            CreateProcessW(PCWSTR(application.as_ptr()),Some(PWSTR(command.as_mut_ptr())),None,None,true,
                CREATE_SUSPENDED|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT|EXTENDED_STARTUPINFO_PRESENT,
                Some(environment.as_ptr().cast()),PCWSTR(cwd.as_ptr()),&startup.StartupInfo,&mut info)
                .map_err(|_|failure("CreateProcess failed"))?;
            let process=own(info.hProcess);let thread=own(info.hThread);
            if let Err(error)=assign(raw(&job),raw(&process)) {
                let _=TerminateProcess(raw(&process),1);
                return Err(error);
            }
            let owned=Self { pid:info.dwProcessId,process,job:Some(job),stdin:input.parent.take(),stdout:stdout.parent.take(),stderr:stderr.parent.take() };
            // On any error after assignment, dropping the Job kills the suspended child.
            before_resume()?;
            if ResumeThread(raw(&thread))==u32::MAX { return Err(failure("Cannot resume child thread")); }
            Ok(owned)
        }
    }
    pub(super) fn active_processes(&self) -> Result<u32> {
        unsafe {
            let mut info=JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
            let job=self.job.as_ref().ok_or_else(||failure("Process Job is closed"))?;
            QueryInformationJobObject(Some(raw(job)),JobObjectBasicAccountingInformation,&mut info as *mut _ as *mut _,std::mem::size_of_val(&info) as u32,None)
                .map_err(|_|failure("Cannot inspect process Job"))?;
            Ok(info.ActiveProcesses)
        }
    }
    pub(super) fn exit_code(&self) -> Result<Option<u32>> {
        unsafe {
            match WaitForSingleObject(raw(&self.process),0) {
                WAIT_TIMEOUT=>Ok(None),
                WAIT_OBJECT_0=>{let mut code=0;GetExitCodeProcess(raw(&self.process),&mut code).map_err(|_|failure("Cannot read process exit code"))?;Ok(Some(code))},
                _=>Err(failure("Cannot observe process exit")),
            }
        }
    }
    pub(super) fn exit_status(&self)->Result<Option<super::Exit>>{self.exit_code().map(|code|code.map(|code|super::Exit{code:Some(code),signal:None}))}
    pub(super) fn soft_terminate(&self)->Result<()>{Ok(())}
    pub(super) fn kill(&self) -> Result<()> {
        let job=self.job.as_ref().ok_or_else(||failure("Process Job is closed"))?;
        unsafe { TerminateJobObject(raw(job),1).map_err(|_|failure("Cannot terminate process Job")) }
    }
    pub(super) fn close_scope(&mut self) {self.job.take();}
}

pub(super) fn blocking(file:&File,input:bool)->Result<()> {
    if !input{return Ok(());}
    use windows::Win32::System::Pipes::{SetNamedPipeHandleState,PIPE_WAIT};
    unsafe{SetNamedPipeHandleState(HANDLE(file.as_raw_handle()),Some(&PIPE_WAIT),None,None).map_err(|_|failure("Cannot configure worker pipe"))}
}





























































































































