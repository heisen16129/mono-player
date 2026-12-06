fn main() {
    match mono_player_lib::run_worker_from_args() {
        Ok(true) => return,
        Ok(false) => {}
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(1);
        }
    }
    std::process::exit(mono_player_lib::run_cli());
}
