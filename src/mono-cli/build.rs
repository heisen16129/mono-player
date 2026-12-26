use std::{env, fs, path::PathBuf};
fn main() {
    let root = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap())
        .join("profiles");
    println!("cargo:rerun-if-changed={}", root.display());
    let mut names = fs::read_dir(root).expect("CLI profile directory")
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let path = entry.path();
            (path.extension().and_then(|v| v.to_str()) == Some("json"))
                .then(|| path.file_stem().and_then(|v| v.to_str()).unwrap().to_owned())
        }).collect::<Vec<_>>();
    names.sort();
    assert!(names.iter().any(|name| name == "all") && names.iter().any(|name| name == "offline"));
    let output = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("profiles.rs");
    fs::write(output, format!("const PROFILES: &[&str] = &{:?};", names)).unwrap();
}
