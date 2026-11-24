include!("src/app_commands.rs");

macro_rules! command_name {
    ($head:ident :: $($tail:ident)::+) => { command_name!($($tail)::+) };
    ($name:ident) => { stringify!($name) };
}
macro_rules! command_names {
    ($($($path:ident)::+),* $(,)?) => { &[$(command_name!($($path)::+)),*] };
}

fn main() {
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
