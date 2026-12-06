include!("src/app_commands.rs");

macro_rules! command_name {
    ($head:ident :: $($tail:ident)::+) => { command_name!($($tail)::+) };
    ($name:ident) => { stringify!($name) };
}
macro_rules! command_names {
    ($($($path:ident)::+),* $(,)?) => { &[$(command_name!($($path)::+)),*] };
}

fn main() {
    embed_plugin_profiles();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let manifest = std::path::Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("examples/web_host.manifest");
        println!("cargo:rerun-if-changed=examples/web_host.manifest");
        println!("cargo:rustc-link-arg-examples=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg-examples=/MANIFESTINPUT:{}", manifest.display());
    }
    println!("cargo:rerun-if-changed=src/app_commands.rs");
    let commands: &[&str] = mono_app_commands!(command_names);
    let permission = format!("[[permission]]\nidentifier = \"app-commands\"\ndescription = \"Native commands for trusted application documents\"\ncommands.allow = [{}]\n",
        commands.iter().map(|name| format!("\"{name}\"")).collect::<Vec<_>>().join(", "));
    let path = std::path::Path::new("permissions/app-commands.toml");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    if std::fs::read_to_string(path).ok().as_deref() != Some(&permission) {
        std::fs::write(path,permission).unwrap();
    }
    tauri_build::try_build(tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().permissions_path_pattern("permissions/app-commands.toml"))).expect("cannot build application permissions");
}

fn embed_plugin_profiles() {
    use std::{fs, path::Path};

    let root = Path::new("../src/plugin-host/boot/profiles");
    println!("cargo:rerun-if-changed={}", root.display());
    let mut index = String::new();
    for (directory, constant) in [("web", "WEB"), ("desktop", "DESKTOP"), ("cli", "CLI")] {
        let mut profiles = Vec::new();
        for item in fs::read_dir(root.join(directory)).expect("read builtin profile directory") {
            let path = item.expect("read builtin profile entry").path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
                continue;
            }
            let name = path.file_stem().and_then(|stem| stem.to_str()).expect("UTF-8 profile name");
            let source = fs::read_to_string(&path).expect("read builtin profile");
            profiles.push((name.to_owned(), source));
        }
        profiles.sort_by(|left, right| left.0.cmp(&right.0));
        if directory == "cli" {
            profile_validation::validate_cli(&profiles);
        } else {
            profile_validation::validate(directory, &profiles);
        }
        index.push_str(&format!("const {constant}: &[(&str, &str)] = &{profiles:?};\n"));
    }
    let output = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    fs::write(output.join("builtin_profiles.rs"), index).expect("write builtin profile index");
}

#[path = "build/profile_validation.rs"]
mod profile_validation;
