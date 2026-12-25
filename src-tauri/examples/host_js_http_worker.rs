fn main() {
    match mono_player_lib::run_worker_from_args() {
        Ok(true) => {},
        Ok(false) => { eprintln!("Expected --mono-host-js-worker"); std::process::exit(2); },
        Err(error) => { eprintln!("{error}"); std::process::exit(1); },
    }
}
