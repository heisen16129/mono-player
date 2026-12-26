//! Desktop controls the independent host process; this does not run playback logic.
use std::{io,os::windows::process::CommandExt,process::{Command,Stdio}};
fn host_executable()->io::Result<std::path::PathBuf>{let exe=std::env::current_exe()?;let host=exe.parent().ok_or_else(||io::Error::other("Missing desktop executable directory"))?.join("mono-host.exe");if !host.is_file(){return Err(io::Error::other(format!("Missing independent host: {}",host.display())));}Ok(host)}
pub(crate) fn launch(args:&[String],web:bool,foreground:bool)->Result<(),String>{
    let mut command=Command::new(host_executable().map_err(|e|e.to_string())?);command.args(args);
    if web{command.env("MONO_WEB_ENABLED","1");}
    if foreground{unsafe{let _=windows::Win32::System::Console::AttachConsole(windows::Win32::System::Console::ATTACH_PARENT_PROCESS);}}
    if !foreground{command.creation_flags(0x08000000).stdin(Stdio::null());}
    let mut child=command.spawn().map_err(|e|e.to_string())?;
    if foreground{let status=child.wait().map_err(|e|e.to_string())?;if !status.success(){return Err(format!("Mono host exited with {status}"));}}
    Ok(())
}
