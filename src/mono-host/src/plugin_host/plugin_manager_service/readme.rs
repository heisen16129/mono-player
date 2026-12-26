use super::super::{manifest, storage_files::TaskFiles};
use std::path::Path;

const MAX_BYTES: u64 = 64 * 1024;

pub(super) fn read(root: &Path, plugin_id: &str, revision: &str) -> Option<String> {
    if !manifest::valid_name(plugin_id) || !manifest::valid_path(plugin_id)
        || revision.len() != 64 || !revision.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }
    let scope = TaskFiles::read_scope(root.to_path_buf()).ok()?;
    let directory = root.join(plugin_id).join(revision);
    // Only known top-level README names inside the installed revision are readable.
    ["README.md", "readme.md", "README", "readme", "README.txt", "readme.txt"]
        .iter()
        .find_map(|name| scope.read_text(&directory.join(name), MAX_BYTES).ok()
            .map(|text| text.trim_start_matches('\u{feff}').trim().to_owned())
            .filter(|text| !text.is_empty()))
}
