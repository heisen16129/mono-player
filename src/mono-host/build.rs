fn main(){
    build_assets();
embed_plugin_profiles();}
fn embed_plugin_profiles() {
    use std::{fs, path::Path};

    let root = Path::new("../mono-web/src/plugin-host/boot/profiles");
    println!("cargo:rerun-if-changed={}", root.display());
    let mut index = String::new();
    for (directory, constant) in [("web", "WEB"), ("desktop", "DESKTOP"), ("cli", "CLI")] {
        let mut profiles = Vec::new();
        let directory_path = if directory == "cli" { Path::new("../mono-cli/profiles").to_owned() } else { root.join(directory) };
        println!("cargo:rerun-if-changed={}", directory_path.display());
        for item in fs::read_dir(directory_path).expect("read builtin profile directory") {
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


#[path="build/profile_validation.rs"]
mod profile_validation;

fn build_assets(){
    use std::{fs,path::{Path,PathBuf}};
    let dist=PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../mono-web/dist");
    println!("cargo:rerun-if-changed={}",dist.display());
    fn collect(root:&Path,dir:&Path,entries:&mut Vec<String>){
        let Ok(children)=fs::read_dir(dir) else{return;};
        for item in children.flatten(){let p=item.path();if p.is_dir(){collect(root,&p,entries);continue;}let name=p.strip_prefix(root).unwrap().to_string_lossy().replace('\\',"/");
            let mime=match p.extension().and_then(|v|v.to_str()).unwrap_or(""){"html"=>"text/html; charset=utf-8","js"|"mjs"=>"text/javascript; charset=utf-8","css"=>"text/css; charset=utf-8","json"=>"application/json","svg"=>"image/svg+xml","png"=>"image/png","jpg"|"jpeg"=>"image/jpeg","webp"=>"image/webp","ico"=>"image/x-icon","woff2"=>"font/woff2","woff"=>"font/woff","wasm"=>"application/wasm",_=>"application/octet-stream"};
            entries.push(format!("{:?} => Some((include_bytes!({:?}), {:?})),",name,p.to_string_lossy(),mime));
        }
    }
    let mut entries=Vec::new();if let Ok(root)=dist.canonicalize(){collect(&root,&root,&mut entries);}entries.sort();
    fs::write(PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("frontend_assets.rs"),format!("pub fn get(name:&str)->Option<(&'static [u8], &'static str)>{{match name{{{} _=>None}}}}",entries.join("\n"))).unwrap();
}
