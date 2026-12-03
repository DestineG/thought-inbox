use crate::storage::{atomic_write_json, backup_corrupted_file};
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MessageStatus {
    Inbox,
    Archived,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Message {
    pub id: String,
    pub content: String,
    pub created_at: String,
    pub updated_at: String,
    pub status: MessageStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MessagesFile {
    pub version: u32,
    pub messages: Vec<Message>,
}

impl Default for MessagesFile {
    fn default() -> Self {
        Self {
            version: 1,
            messages: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImportResult {
    pub imported: usize,
    pub skipped: usize,
    pub failed: usize,
}

pub struct MessageStore {
    file_path: PathBuf,
    backup_dir: PathBuf,
    data: MessagesFile,
    pub revision: u64,
}

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

impl MessageStore {
    pub fn load(file_path: PathBuf, backup_dir: PathBuf) -> Self {
        let mut data = Self::read_with_recovery(&file_path, &backup_dir);
        let original_len = data.messages.len();

        // Purge expired soft-deleted items older than 60 seconds on startup.
        let cutoff = Utc::now() - Duration::seconds(60);
        data.messages.retain(|m| match &m.deleted_at {
            None => true,
            Some(ts) => DateTime::parse_from_rfc3339(ts)
                .map(|dt| dt.with_timezone(&Utc) > cutoff)
                .unwrap_or(false),
        });

        let store = Self {
            file_path,
            backup_dir,
            data,
            revision: 1,
        };

        if store.data.messages.len() != original_len {
            let _ = store.persist(&store.data);
        }

        store
    }

    fn read_with_recovery(file_path: &Path, backup_dir: &Path) -> MessagesFile {
        if !file_path.exists() {
            return MessagesFile::default();
        }

        match fs::read_to_string(file_path) {
            Ok(raw) => match serde_json::from_str::<MessagesFile>(&raw) {
                Ok(parsed) => parsed,
                Err(_) => {
                    backup_corrupted_file(file_path, backup_dir);
                    let bak_path = backup_dir.join("messages.json.bak");
                    if let Ok(bak_raw) = fs::read_to_string(bak_path) {
                        if let Ok(parsed) = serde_json::from_str::<MessagesFile>(&bak_raw) {
                            return parsed;
                        }
                    }
                    MessagesFile::default()
                }
            },
            Err(_) => MessagesFile::default(),
        }
    }

    fn persist(&self, candidate: &MessagesFile) -> Result<(), String> {
        atomic_write_json(&self.file_path, Some(&self.backup_dir), candidate)
    }

    /// Returns all active (non-deleted) messages sorted newest first,
    /// with a stable tie-breaker on `id`.
    pub fn list_active(&self) -> Vec<Message> {
        let mut items: Vec<Message> = self
            .data
            .messages
            .iter()
            .filter(|m| m.deleted_at.is_none())
            .cloned()
            .collect();
        items.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| b.id.cmp(&a.id)));
        items
    }

    pub fn create(&mut self, raw_content: String) -> Result<Message, String> {
        let content = raw_content.trim().to_string();
        if content.is_empty() {
            return Err("留言内容不能为空".to_string());
        }

        let now = now_iso();
        let message = Message {
            id: Uuid::new_v4().to_string(),
            content,
            created_at: now.clone(),
            updated_at: now,
            status: MessageStatus::Inbox,
            deleted_at: None,
        };

        let mut next = self.data.clone();
        next.messages.push(message.clone());
        self.persist(&next)?;
        self.data = next;
        self.revision += 1;
        Ok(message)
    }

    pub fn update(&mut self, id: &str, raw_content: String) -> Result<Message, String> {
        let content = raw_content.trim().to_string();
        if content.is_empty() {
            return Err("留言内容不能为空".to_string());
        }

        let mut next = self.data.clone();
        let target = next
            .messages
            .iter_mut()
            .find(|m| m.id == id && m.deleted_at.is_none())
            .ok_or_else(|| "未找到对应留言".to_string())?;

        target.content = content;
        target.updated_at = now_iso();
        let updated = target.clone();

        self.persist(&next)?;
        self.data = next;
        self.revision += 1;
        Ok(updated)
    }

    pub fn soft_delete(&mut self, id: &str) -> Result<Message, String> {
        let mut next = self.data.clone();
        let target = next
            .messages
            .iter_mut()
            .find(|m| m.id == id && m.deleted_at.is_none())
            .ok_or_else(|| "未找到对应留言".to_string())?;

        target.deleted_at = Some(now_iso());
        let deleted = target.clone();

        self.persist(&next)?;
        self.data = next;
        self.revision += 1;
        Ok(deleted)
    }

    pub fn restore_deleted(&mut self, id: &str) -> Result<Message, String> {
        let mut next = self.data.clone();
        let target = next
            .messages
            .iter_mut()
            .find(|m| m.id == id && m.deleted_at.is_some())
            .ok_or_else(|| "该留言已无法撤销删除".to_string())?;

        target.deleted_at = None;
        let restored = target.clone();

        self.persist(&next)?;
        self.data = next;
        self.revision += 1;
        Ok(restored)
    }

    pub fn purge_deleted(&mut self, id: &str) -> Result<(), String> {
        let mut next = self.data.clone();
        let before = next.messages.len();
        next.messages
            .retain(|m| !(m.id == id && m.deleted_at.is_some()));
        if next.messages.len() == before {
            return Ok(());
        }
        self.persist(&next)?;
        self.data = next;
        Ok(())
    }

    pub fn set_status(&mut self, ids: &[String], status: MessageStatus) -> Result<usize, String> {
        if ids.is_empty() {
            return Ok(0);
        }
        let id_set: HashSet<&str> = ids.iter().map(String::as_str).collect();
        let mut next = self.data.clone();
        let now = now_iso();
        let mut changed = 0usize;

        for msg in &mut next.messages {
            if msg.deleted_at.is_none() && id_set.contains(msg.id.as_str()) && msg.status != status
            {
                msg.status = status;
                msg.updated_at = now.clone();
                changed += 1;
            }
        }

        if changed > 0 {
            self.persist(&next)?;
            self.data = next;
            self.revision += 1;
        }
        Ok(changed)
    }

    pub fn export_to(&self, dest: &Path) -> Result<usize, String> {
        let active: Vec<Message> = self
            .list_active()
            .into_iter()
            .map(|mut m| {
                m.deleted_at = None;
                m
            })
            .collect();
        let count = active.len();
        let export_payload = MessagesFile {
            version: 1,
            messages: active,
        };
        atomic_write_json(dest, None, &export_payload)?;
        Ok(count)
    }

    pub fn import_from(&mut self, src: &Path) -> Result<ImportResult, String> {
        let raw = fs::read_to_string(src).map_err(|e| format!("读取导入文件失败: {e}"))?;
        let root: Value =
            serde_json::from_str(&raw).map_err(|e| format!("JSON 格式无效: {e}"))?;

        let arr = root
            .get("messages")
            .and_then(|v| v.as_array())
            .ok_or_else(|| "导入文件缺少 messages 数组字段".to_string())?;

        let mut next = self.data.clone();
        let mut existing_ids: HashSet<String> = next
            .messages
            .iter()
            .filter(|m| m.deleted_at.is_none())
            .map(|m| m.id.clone())
            .collect();

        let mut imported = 0usize;
        let mut skipped = 0usize;
        let mut failed = 0usize;

        for item in arr {
            match parse_import_message(item) {
                Some(msg) => {
                    if existing_ids.contains(&msg.id) {
                        skipped += 1;
                    } else {
                        existing_ids.insert(msg.id.clone());
                        next.messages.push(msg);
                        imported += 1;
                    }
                }
                None => {
                    failed += 1;
                }
            }
        }

        if imported > 0 {
            self.persist(&next)?;
            self.data = next;
            self.revision += 1;
        }

        Ok(ImportResult {
            imported,
            skipped,
            failed,
        })
    }
}

fn parse_import_message(value: &Value) -> Option<Message> {
    let obj = value.as_object()?;
    let id = obj.get("id")?.as_str()?.trim();
    let content = obj.get("content")?.as_str()?.trim();
    let created_at = obj.get("created_at")?.as_str()?.trim();
    let updated_at = obj
        .get("updated_at")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or(created_at);
    let status_str = obj.get("status")?.as_str()?.trim().to_lowercase();

    if id.is_empty() || content.is_empty() {
        return None;
    }

    // Validate ISO 8601 timestamps.
    let created_dt = DateTime::parse_from_rfc3339(created_at).ok()?;
    let updated_dt = DateTime::parse_from_rfc3339(updated_at).ok()?;

    let status = match status_str.as_str() {
        "inbox" => MessageStatus::Inbox,
        "archived" => MessageStatus::Archived,
        _ => return None,
    };

    Some(Message {
        id: id.to_string(),
        content: content.to_string(),
        created_at: created_dt
            .with_timezone(&Utc)
            .to_rfc3339_opts(SecondsFormat::Millis, true),
        updated_at: updated_dt
            .with_timezone(&Utc)
            .to_rfc3339_opts(SecondsFormat::Millis, true),
        status,
        deleted_at: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!("thought_inbox_test_{name}_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_crud_soft_delete_and_restore() {
        let dir = temp_dir("crud");
        let file = dir.join("messages.json");
        let bak = dir.join("backup");

        let mut store = MessageStore::load(file.clone(), bak.clone());
        assert!(store.create("   ".to_string()).is_err());

        let m1 = store.create("  First thought \n".to_string()).unwrap();
        assert_eq!(m1.content, "First thought");
        assert_eq!(m1.status, MessageStatus::Inbox);

        let updated = store.update(&m1.id, "Edited thought".to_string()).unwrap();
        assert_eq!(updated.created_at, m1.created_at);
        assert_eq!(updated.content, "Edited thought");

        store.soft_delete(&m1.id).unwrap();
        assert_eq!(store.list_active().len(), 0);

        // Reload from disk before undo -> should still be restorable!
        let mut reloaded = MessageStore::load(file.clone(), bak.clone());
        assert_eq!(reloaded.list_active().len(), 0);
        reloaded.restore_deleted(&m1.id).unwrap();
        assert_eq!(reloaded.list_active().len(), 1);

        reloaded
            .set_status(&[m1.id.clone()], MessageStatus::Archived)
            .unwrap();
        assert_eq!(reloaded.list_active()[0].status, MessageStatus::Archived);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn test_export_and_merge_import() {
        let dir = temp_dir("import_export");
        let file = dir.join("messages.json");
        let bak = dir.join("backup");
        let export_file = dir.join("export.json");

        let mut store = MessageStore::load(file.clone(), bak.clone());
        let m1 = store.create("Idea A".to_string()).unwrap();
        let exported = store.export_to(&export_file).unwrap();
        assert_eq!(exported, 1);

        // Create mixed import file: 1 duplicate, 1 valid new, 1 invalid status
        let import_file = dir.join("import.json");
        let payload = serde_json::json!({
            "version": 1,
            "messages": [
                {
                    "id": m1.id,
                    "content": "Should be skipped",
                    "created_at": m1.created_at,
                    "updated_at": m1.updated_at,
                    "status": "inbox"
                },
                {
                    "id": "new-id-1",
                    "content": "Imported idea",
                    "created_at": "2026-12-03T09:00:00Z",
                    "updated_at": "2026-12-03T09:00:00Z",
                    "status": "archived"
                },
                {
                    "id": "bad-status",
                    "content": "Invalid",
                    "created_at": "2026-12-03T09:00:00Z",
                    "updated_at": "2026-12-03T09:00:00Z",
                    "status": "selected"
                }
            ]
        });
        fs::write(&import_file, serde_json::to_string(&payload).unwrap()).unwrap();

        let res = store.import_from(&import_file).unwrap();
        assert_eq!(
            res,
            ImportResult {
                imported: 1,
                skipped: 1,
                failed: 1
            }
        );

        let active = store.list_active();
        assert_eq!(active.len(), 2);
        // Existing item must NOT be overwritten
        assert_eq!(
            active.iter().find(|m| m.id == m1.id).unwrap().content,
            "Idea A"
        );

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn test_corrupt_file_recovers_from_backup() {
        let dir = temp_dir("corrupt");
        let file = dir.join("messages.json");
        let bak = dir.join("backup");

        let mut store = MessageStore::load(file.clone(), bak.clone());
        store.create("Keep me safe".to_string()).unwrap();
        // Second write creates messages.json.bak
        store.create("Second item".to_string()).unwrap();

        // Corrupt main file
        fs::write(&file, "{ not valid json").unwrap();

        let recovered = MessageStore::load(file.clone(), bak.clone());
        assert!(!recovered.list_active().is_empty());

        let _ = fs::remove_dir_all(dir);
    }
}
