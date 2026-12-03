use chrono::Utc;
use serde::Serialize;
use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::thread;
use std::time::Duration;

/// Atomically writes a JSON-serializable value to `path` via a same-directory temp file.
/// Optionally saves a backup copy of the previous file into `backup_dir` before replacing.
pub fn atomic_write_json<T: Serialize>(
    path: &Path,
    backup_dir: Option<&Path>,
    data: &T,
) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("Invalid file path: {}", path.display()))?;
    fs::create_dir_all(parent)
        .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;

    let serialized =
        serde_json::to_string_pretty(data).map_err(|e| format!("JSON serialization error: {e}"))?;

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("data.json");

    let tmp_path = parent.join(format!("{file_name}.tmp.{}", std::process::id()));

    {
        let mut tmp_file = File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp file {}: {e}", tmp_path.display()))?;
        tmp_file
            .write_all(serialized.as_bytes())
            .map_err(|e| format!("Failed to write temp file: {e}"))?;
        tmp_file
            .sync_all()
            .map_err(|e| format!("Failed to sync temp file: {e}"))?;
    }

    // Best-effort backup of the last known good file before overwriting.
    if path.exists() {
        if let Some(bdir) = backup_dir {
            if fs::create_dir_all(bdir).is_ok() {
                let bak_path = bdir.join(format!("{file_name}.bak"));
                let _ = fs::copy(path, bak_path);
            }
        }
    }

    // Atomic replace with brief retries for transient Windows antivirus/file locks.
    let mut last_err = None;
    for attempt in 0..4 {
        match fs::rename(&tmp_path, path) {
            Ok(()) => {
                last_err = None;
                break;
            }
            Err(e) => {
                last_err = Some(e);
                if attempt < 3 {
                    thread::sleep(Duration::from_millis(20 * (attempt as u64 + 1)));
                }
            }
        }
    }

    if let Some(e) = last_err {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!(
            "Failed to replace {}: {e}",
            path.display()
        ));
    }

    Ok(())
}

/// Copies a corrupted file into `backup_dir` with a timestamp so user data is never lost.
pub fn backup_corrupted_file(path: &Path, backup_dir: &Path) {
    if !path.exists() {
        return;
    }
    if fs::create_dir_all(backup_dir).is_err() {
        return;
    }
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("data.json");
    let ts = Utc::now().format("%Y%m%dT%H%M%SZ");
    let corrupt_path = backup_dir.join(format!("{file_name}.corrupt.{ts}"));
    let _ = fs::copy(path, corrupt_path);
}
