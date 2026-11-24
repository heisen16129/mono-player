//! Separate executable for validating the Web carrier without replacing a running desktop binary.
fn main() {
    match mono_player_lib::run_worker_from_args() {
        Ok(true) => return,
        Ok(false) => {},
        Err(error) => { eprintln!("{error}"); std::process::exit(1); },
    }
    mono_player_lib::run_web();
}
