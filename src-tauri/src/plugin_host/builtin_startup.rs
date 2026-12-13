//! The default startup contribution ships with Mono, not the user's archives.
use super::{manifest::{self, Trust}, package::VerifiedPackage};
use crate::models::plugin_host::Result;
use sha2::{Digest, Sha256};

pub(super) const MANIFEST: &[u8] = include_bytes!("../../../src/plugins/startup-ui/manifest.json");
const FILES: &[(&str, &[u8])] = &[
    ("index.html", include_bytes!("../../../src/plugins/startup-ui/index.html")),
    ("startup.css", include_bytes!("../../../src/plugins/startup-ui/startup.css")),
    ("startup.js", include_bytes!("../../../src/plugins/startup-ui/startup.js")),
];

pub(super) fn revision() -> String {
    let mut digest = Sha256::new();
    digest.update(Sha256::digest(MANIFEST));
    for &(name, bytes) in FILES {
        digest.update(Sha256::digest(name.as_bytes()));
        digest.update(Sha256::digest(bytes));
    }
    format!("{:x}", digest.finalize())
}

pub(super) fn package() -> Result<VerifiedPackage> {
    let manifest = manifest::parse(MANIFEST, Trust::Builtin, env!("CARGO_PKG_VERSION"))?;
    Ok(VerifiedPackage {
        manifest,
        revision: revision(),
        files: FILES.iter().map(|&(name, bytes)| (name.to_owned(), bytes.to_vec())).collect(),
    })
}
