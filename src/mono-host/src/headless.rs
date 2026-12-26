//! Native process initialization and shutdown. No desktop framework.
type Result<T>=std::result::Result<T,Box<dyn std::error::Error>>;
pub(crate) fn run_headless(args: &[String]) -> Result<()> {
    let mut profile = "all".to_owned();
    let mut specified = false;
    let mut foreground = false;
    let mut desktop_owner=None;
    let mut args = args;
    while !args.is_empty() {
        match args {
            [flag, name, rest @ ..] if flag=="--profile" && !specified => {
                if !crate::plugin_host::profile::cli_profiles().iter().any(|(id,_)|*id==name) {
                    return Err(format!("Unknown host profile {name}").into());
                }
                profile=name.clone();specified=true;args=rest;
            }
            [flag, rest @ ..] if flag=="--foreground" && !foreground => {foreground=true;args=rest;}
            [flag, pid, rest @ ..] if flag=="--desktop-start" && desktop_owner.is_none()=>{
                desktop_owner=Some(pid.parse::<u32>()?);args=rest;
            }
            _ => return Err("Usage: mono-player.exe --headless [--profile NAME] [--foreground]".into()),
        }
    }
    if foreground {
        use windows::Win32::System::Console::{AttachConsole, ATTACH_PARENT_PROCESS};
        // A release desktop executable has a Windows subsystem. Attach only
        // when the caller explicitly selected terminal foreground mode.
        unsafe { let _ = AttachConsole(ATTACH_PARENT_PROCESS); }
    }
    let executable=std::env::current_exe()?;
    let dev=if cfg!(debug_assertions){std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().and_then(std::path::Path::parent).map(std::path::Path::to_owned)}else{None};
    crate::paths::prepare("com.local.mono-player",&executable,dev.as_deref())?;
    run(profile,desktop_owner)
}

fn run(profile: String,desktop_owner:Option<u32>) -> Result<()> {
    let root=crate::paths::portable().map(std::path::Path::to_owned).unwrap_or_else(||dirs::data_dir().expect("Roaming directory unavailable").join("com.local.mono-player"));
    let cache=if crate::paths::portable().is_some(){root.join("cache")}else{dirs::cache_dir().ok_or("Cache directory unavailable")?.join("com.local.mono-player")};
    let app=crate::context::HostContext::new(root,cache);
    // Desktop-owned hosts must not outlive their launching desktop, even if
    // it crashes, Tauri dev is interrupted, or the IPC shutdown is lost.
    // Independent CLI/Web starts have no owner and remain independent.
    if let Some(pid)=desktop_owner { monitor_desktop_owner(&app,pid)?; }
    crate::application::initialize_with_library_lock(&app,desktop_owner.is_none(),crate::plugin_host::profile::native::before_workers)?;
    if app.is_exiting() { crate::application::shutdown(&app); return Ok(()); }
    crate::plugin_host::profile::native::activate_initial(&app,&profile)?;
    crate::plugin_host::web::start(&app).map_err(std::io::Error::other)?;
    crate::local_ipc::start(app.clone(),profile)?;
    // The required native services and IPC listener are ready. Existing
    // third-party activation is asynchronous so optional network I/O cannot
    // delay the desktop connection or the CLI host-ready response.
    crate::plugin_host::third_party_startup::schedule(&app,false);
    crate::runtime::block_on(app.wait_for_exit());
    crate::application::shutdown(&app);
    if app.exit_code()!=0{return Err(format!("Host stopped with code {}",app.exit_code()).into());}
    Ok(())
}

fn monitor_desktop_owner(app:&crate::context::HostContext,pid:u32)->Result<()> {
    use std::os::windows::io::{AsRawHandle,FromRawHandle,OwnedHandle};
    use windows_sys::Win32::{Foundation::{WAIT_OBJECT_0,WAIT_TIMEOUT},System::Threading::{OpenProcess,QueryFullProcessImageNameW,WaitForSingleObject,PROCESS_QUERY_LIMITED_INFORMATION,PROCESS_SYNCHRONIZE}};
    // Hold the native process object, not just a PID that Windows may reuse.
    // Open before initializing services so failed Desktop startup cannot
    // leave the Host or any newly spawned workers running.
    let raw=unsafe{OpenProcess(PROCESS_SYNCHRONIZE|PROCESS_QUERY_LIMITED_INFORMATION,0,pid)};
    if raw.is_null(){return Err(std::io::Error::last_os_error().into());}
    let owner=unsafe{OwnedHandle::from_raw_handle(raw.cast())};
    let mut path=vec![0u16;32768];let mut len=path.len() as u32;
    if unsafe{QueryFullProcessImageNameW(owner.as_raw_handle().cast(),0,path.as_mut_ptr(),&mut len)}==0{return Err(std::io::Error::last_os_error().into());}
    let actual=std::path::PathBuf::from(String::from_utf16_lossy(&path[..len as usize])).canonicalize()?;
    let expected=std::env::current_exe()?.with_file_name("mono-player.exe").canonicalize()?;
    if !actual.to_string_lossy().eq_ignore_ascii_case(&expected.to_string_lossy()) {return Err("Desktop owner identity mismatch".into());}
    if unsafe{WaitForSingleObject(owner.as_raw_handle().cast(),0)}!=WAIT_TIMEOUT {
        return Err("Desktop owner already exited".into());
    }
    let app=app.clone();
    std::thread::Builder::new().name("mono-desktop-owner".into()).spawn(move||{
        while !app.is_exiting(){
            match unsafe{WaitForSingleObject(owner.as_raw_handle().cast(),250)}{
                WAIT_TIMEOUT=>{},
                WAIT_OBJECT_0=>{app.exit(0);break;},
                _=>{eprintln!("Desktop owner wait failed: {}",std::io::Error::last_os_error());app.exit(1);break;}
            }
        }
    })?;
    Ok(())
}
