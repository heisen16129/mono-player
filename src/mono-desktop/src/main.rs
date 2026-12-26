#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
fn main(){match mono_player_lib::run_headless_from_args(){Ok(true)=>return,Ok(false)=>{},Err(error)=>{eprintln!("{error}");std::process::exit(1);}}mono_player_lib::run();}
