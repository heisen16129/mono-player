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

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn reads_only_usable_readme_from_requested_package_revision() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let id = "org.mono.readme-test";
        let revision = "a".repeat(64);
        let folder = root.join(id).join(&revision);
        fs::create_dir_all(folder.join("nested")).unwrap();
        fs::write(folder.join("nested").join("README.md"), "Ignore this file").unwrap();
        assert_eq!(read(&root, id, &revision), None);

        let readme = folder.join("README.md");
        fs::write(&readme, "  # Plugin documentation\n").unwrap();
        assert_eq!(read(&root, id, &revision).as_deref(), Some("# Plugin documentation"));
        assert_eq!(read(&root, id, &"b".repeat(64)), None);
        assert_eq!(read(&root, "../test", &revision), None);

        fs::write(&readme, "   ").unwrap();
        assert_eq!(read(&root, id, &revision), None);
        fs::write(&readme, [0xff]).unwrap();
        assert_eq!(read(&root, id, &revision), None);
        fs::write(&readme, vec![b'a'; MAX_BYTES as usize + 1]).unwrap();
        assert_eq!(read(&root, id, &revision), None);
        fs::remove_file(readme).unwrap();
        fs::remove_file(folder.join("nested").join("README.md")).unwrap();
        fs::remove_dir(folder.join("nested")).unwrap();
        fs::remove_dir(folder).unwrap();
        fs::remove_dir(root.join(id)).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
