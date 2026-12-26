#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
fn main(){
    let result=(||->Result<(),String>{
        if mono_host::workers::run_worker_from_args()?{return Ok(());}
        let args=std::env::args().skip(1).collect::<Vec<_>>();
        #[cfg(windows)]{if args.first().is_some_and(|arg|arg=="--headless"){return mono_host::run_headless(&args[1..]);}}
        Err("Usage: mono-host --headless [--profile NAME] [--foreground]".into())
    })();if let Err(error)=result{eprintln!("{error}");std::process::exit(1);}
}
