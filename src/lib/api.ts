import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { ImportResult, Message, MessageStatus } from "../types/message";
import type { AppSettings, ShortcutRegistrationStatus } from "../types/settings";

export const api = {
  listMessages: () => invoke<Message[]>("list_messages"),

  createMessage: (content: string) =>
    invoke<Message>("create_message", { content }),

  updateMessage: (id: string, content: string) =>
    invoke<Message>("update_message", { id, content }),

  deleteMessage: (id: string) => invoke<Message>("delete_message", { id }),

  restoreDeletedMessage: (id: string) =>
    invoke<Message>("restore_deleted_message", { id }),

  purgeDeletedMessage: (id: string) =>
    invoke<void>("purge_deleted_message", { id }),

  updateMessagesStatus: (ids: string[], status: MessageStatus) =>
    invoke<number>("update_messages_status", { ids, status }),

  exportMessages: (path: string) => invoke<number>("export_messages", { path }),

  importMessages: (path: string) =>
    invoke<ImportResult>("import_messages", { path }),

  getSettings: () => invoke<AppSettings>("get_settings"),

  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>("update_settings", { settings }),

  getShortcutStatus: () =>
    invoke<ShortcutRegistrationStatus>("get_shortcut_status"),

  getDataDir: () => invoke<string>("get_data_dir"),

  openDataDir: () => invoke<void>("open_data_dir"),

  getDraft: () => invoke<string>("get_draft"),

  saveDraft: (content: string) => invoke<void>("save_draft", { content }),

  hideQuickCapture: () => invoke<void>("hide_quick_capture_window"),

  showQuickCapture: () => invoke<void>("show_quick_capture_window"),

  showMainWindow: (openSettings = false) =>
    invoke<void>("show_main_window_cmd", { openSettings }),

  resizeQuickCapture: (height: number) =>
    invoke<void>("resize_quick_capture", { height }),

  copyToClipboard: async (text: string): Promise<void> => {
    try {
      await writeText(text);
    } catch {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error("写入剪贴板失败");
      }
    }
  },
};
