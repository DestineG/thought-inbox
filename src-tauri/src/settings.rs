use crate::storage::{atomic_write_json, backup_corrupted_file};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_QUICK_CAPTURE_SHORTCUT: &str = "Ctrl+Alt+Space";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    System,
    Light,
    Dark,
}

impl Default for ThemeMode {
    fn default() -> Self {
        Self::System
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CopyFormat {
    Numbered,
    Plain,
    AiPrompt,
}

impl Default for CopyFormat {
    fn default() -> Self {
        Self::Numbered
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    pub launch_at_startup: bool,
    pub close_to_tray: bool,
    pub theme: ThemeMode,
    pub quick_capture_shortcut: String,
    pub open_main_shortcut: String,
    pub auto_hide_after_save: bool,
    pub quick_capture_always_on_top: bool,
    pub auto_archive_after_copy: bool,
    pub copy_format: CopyFormat,
    pub main_window_bounds: Option<WindowBounds>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            launch_at_startup: false,
            close_to_tray: true,
            theme: ThemeMode::System,
            quick_capture_shortcut: DEFAULT_QUICK_CAPTURE_SHORTCUT.to_string(),
            open_main_shortcut: String::new(),
            auto_hide_after_save: true,
            quick_capture_always_on_top: true,
            auto_archive_after_copy: false,
            copy_format: CopyFormat::Numbered,
            main_window_bounds: None,
        }
    }
}

pub struct SettingsStore {
    file_path: PathBuf,
    backup_dir: PathBuf,
    draft_path: PathBuf,
    pub settings: AppSettings,
}

impl SettingsStore {
    pub fn load(file_path: PathBuf, backup_dir: PathBuf, draft_path: PathBuf) -> Self {
        let settings = Self::read_or_default(&file_path, &backup_dir);
        Self {
            file_path,
            backup_dir,
            draft_path,
            settings,
        }
    }

    fn read_or_default(file_path: &Path, backup_dir: &Path) -> AppSettings {
        if !file_path.exists() {
            return AppSettings::default();
        }
        match fs::read_to_string(file_path) {
            Ok(raw) => match serde_json::from_str::<AppSettings>(&raw) {
                Ok(parsed) => parsed,
                Err(_) => {
                    backup_corrupted_file(file_path, backup_dir);
                    AppSettings::default()
                }
            },
            Err(_) => AppSettings::default(),
        }
    }

    pub fn save(&mut self, next: AppSettings) -> Result<AppSettings, String> {
        atomic_write_json(&self.file_path, Some(&self.backup_dir), &next)?;
        self.settings = next.clone();
        Ok(next)
    }

    pub fn get_draft(&self) -> String {
        fs::read_to_string(&self.draft_path).unwrap_or_default()
    }

    pub fn save_draft(&self, content: &str) -> Result<(), String> {
        if let Some(parent) = self.draft_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("创建草稿目录失败: {e}"))?;
        }
        if content.is_empty() {
            if self.draft_path.exists() {
                let _ = fs::remove_file(&self.draft_path);
            }
            return Ok(());
        }
        fs::write(&self.draft_path, content).map_err(|e| format!("保存草稿失败: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use uuid::Uuid;

    #[test]
    fn test_settings_default_and_corrupt_recovery() {
        let dir = env::temp_dir().join(format!("thought_inbox_settings_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        let bak = dir.join("backup");
        let draft = dir.join("draft.txt");

        let mut store = SettingsStore::load(path.clone(), bak.clone(), draft.clone());
        assert_eq!(store.settings, AppSettings::default());

        let mut modified = store.settings.clone();
        modified.theme = ThemeMode::Dark;
        modified.auto_archive_after_copy = true;
        store.save(modified.clone()).unwrap();

        let reloaded = SettingsStore::load(path.clone(), bak.clone(), draft.clone());
        assert_eq!(reloaded.settings, modified);

        // Corrupt settings file -> safely falls back to defaults
        fs::write(&path, "{ corrupt").unwrap();
        let recovered = SettingsStore::load(path.clone(), bak.clone(), draft.clone());
        assert_eq!(recovered.settings, AppSettings::default());

        // Draft persistence
        recovered.save_draft("未保存的想法").unwrap();
        assert_eq!(recovered.get_draft(), "未保存的想法");
        recovered.save_draft("").unwrap();
        assert_eq!(recovered.get_draft(), "");

        let _ = fs::remove_dir_all(dir);
    }
}
