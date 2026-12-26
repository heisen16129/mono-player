#[cfg(windows)]
mod client;
#[cfg(windows)]
mod command;
#[cfg(windows)]
mod commands;
#[cfg(windows)]
mod ipc;
#[cfg(windows)]
mod lyrics;
#[cfg(windows)]
mod online;
#[cfg(windows)]
mod plugins;
#[cfg(windows)]
mod location;

#[cfg(windows)]
fn main() { std::process::exit(client::run_cli()); }

#[cfg(not(windows))]
fn main() { eprintln!("Mono CLI currently supports Windows."); std::process::exit(1); }
