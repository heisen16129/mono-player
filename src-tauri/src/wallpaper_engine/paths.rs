use crate::plugin_host::storage_files::local as fs;
use std::path::{Path, PathBuf};

fn engine_directory(path: &Path) -> Option<String> {
    let name = path.file_name()?.to_str()?;
    if !name.eq_ignore_ascii_case("wallpaper32.exe")
        && !name.eq_ignore_ascii_case("wallpaper64.exe")
    {
        return None;
    }
    // Resolve separators, extended prefixes and filesystem aliases before comparing.
    let canonical = fs::canonicalize(path).ok()?;
    if !fs::is_file(&canonical) {
        return None;
    }
    Some(canonical.parent()?.to_string_lossy().to_lowercase())
}

pub(super) fn select_running_engine(
    expected: &Path,
    running: &[PathBuf],
) -> Result<Option<PathBuf>, String> {
    if running.is_empty() {
        return Ok(None);
    }
    let expected_directory = engine_directory(expected).ok_or_else(|| {
        format!(
            "无法核实扫描到的 Wallpaper Engine 程序：{}",
            expected.display()
        )
    })?;
    if let Some(actual) = running
        .iter()
        .find(|path| engine_directory(path).as_ref() == Some(&expected_directory))
    {
        return Ok(Some(actual.clone()));
    }
    Err(format!(
        "正在运行的 Wallpaper Engine 与扫描到的安装目录不一致。扫描程序：{}；运行程序：{}",
        expected.display(),
        running
            .iter()
            .map(|path| path.display().to_string())
            .collect::<Vec<_>>()
            .join("；")
    ))
}

