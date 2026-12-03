import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  Copy,
  Inbox,
  Minus,
  Settings,
  X,
} from "lucide-react";
import { MessageInput } from "../components/MessageInput";
import { MessageList } from "../components/MessageList";
import { Toast, type ToastData } from "../components/Toast";
import { SettingsView } from "./SettingsView";
import { api } from "../lib/api";
import { COPY_FORMAT_LABELS, formatMessagesForCopy } from "../lib/format";
import type { Message, MessageStatus } from "../types/message";
import type { AppSettings, CopyFormat } from "../types/settings";

interface MainViewProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
}

export function MainView({ settings, onUpdateSettings }: MainViewProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeTab, setActiveTab] = useState<MessageStatus>("inbox");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showSettings, setShowSettings] = useState(false);
  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const [toast, setToast] = useState<ToastData | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const pendingPurgeRef = useRef<{ id: string; timer: number } | null>(null);
  const formatMenuRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback(
    (
      message: string,
      tone: "default" | "success" | "error" = "default",
      action?: { label: string; onClick: () => void },
      durationMs = 2600,
    ) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      const id = Date.now();
      setToast({
        id,
        message,
        tone,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      toastTimerRef.current = window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, durationMs);
    },
    [],
  );

  const loadMessages = useCallback(async () => {
    try {
      const list = await api.listMessages();
      setMessages(list);
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const valid = new Set(list.map((m) => m.id));
        const next = new Set<string>();
        prev.forEach((id) => {
          if (valid.has(id)) next.add(id);
        });
        return next;
      });
    } catch (err) {
      showToast(typeof err === "string" ? err : "加载留言失败", "error");
    }
  }, [showToast]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  // Listen to backend sync events and tray "open-settings" event
  useEffect(() => {
    const cleanups: (() => void)[] = [];

    listen("messages-updated", () => {
      void loadMessages();
    }).then((fn) => cleanups.push(fn));

    listen("open-settings", () => {
      setShowSettings(true);
    }).then((fn) => cleanups.push(fn));

    const onWindowFocus = () => {
      void loadMessages();
    };
    window.addEventListener("focus", onWindowFocus);

    return () => {
      cleanups.forEach((fn) => fn());
      window.removeEventListener("focus", onWindowFocus);
    };
  }, [loadMessages]);

  // Close format dropdown on outside click
  useEffect(() => {
    if (!formatMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        formatMenuRef.current &&
        !formatMenuRef.current.contains(e.target as Node)
      ) {
        setFormatMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [formatMenuOpen]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (pendingPurgeRef.current) {
        window.clearTimeout(pendingPurgeRef.current.timer);
      }
    };
  }, []);

  const inboxCount = useMemo(
    () => messages.filter((m) => m.status === "inbox").length,
    [messages],
  );
  const archivedCount = useMemo(
    () => messages.filter((m) => m.status === "archived").length,
    [messages],
  );

  const visibleMessages = useMemo(
    () => messages.filter((m) => m.status === activeTab),
    [messages, activeTab],
  );

  const handleTabChange = (tab: MessageStatus) => {
    if (tab === activeTab) return;
    setActiveTab(tab);
    // Clear temporary selection when switching Inbox / Archived
    setSelectedIds(new Set());
  };

  const handleToggleCheck = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected =
    visibleMessages.length > 0 &&
    visibleMessages.every((m) => selectedIds.has(m.id));

  const handleToggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleMessages.map((m) => m.id)));
    }
  };

  const handleCreate = async (content: string) => {
    try {
      await api.createMessage(content);
      if (activeTab !== "inbox") {
        setActiveTab("inbox");
        setSelectedIds(new Set());
      }
      showToast("已保存", "success", undefined, 1600);
    } catch (err) {
      showToast(typeof err === "string" ? err : "保存失败", "error");
      throw err;
    }
  };

  const handleUpdate = async (id: string, content: string) => {
    try {
      await api.updateMessage(id, content);
      showToast("已更新", "success", undefined, 1600);
    } catch (err) {
      showToast(typeof err === "string" ? err : "更新失败", "error");
      throw err;
    }
  };

  const handleCopySingle = async (message: Message) => {
    try {
      await api.copyToClipboard(message.content);
      showToast("已复制到剪贴板", "success", undefined, 1800);
    } catch (err) {
      showToast(typeof err === "string" ? err : "复制失败", "error");
    }
  };

  const handleArchiveToggle = async (message: Message) => {
    const nextStatus: MessageStatus =
      message.status === "inbox" ? "archived" : "inbox";
    try {
      await api.updateMessagesStatus([message.id], nextStatus);
      setSelectedIds((prev) => {
        if (!prev.has(message.id)) return prev;
        const next = new Set(prev);
        next.delete(message.id);
        return next;
      });
      showToast(
        nextStatus === "archived" ? "已归档" : "已恢复到 Inbox",
        "success",
        undefined,
        1800,
      );
    } catch (err) {
      showToast(typeof err === "string" ? err : "更新状态失败", "error");
    }
  };

  const handleDelete = async (message: Message) => {
    // Purge any previous pending soft-delete before starting a new undo window
    if (pendingPurgeRef.current) {
      window.clearTimeout(pendingPurgeRef.current.timer);
      const prevId = pendingPurgeRef.current.id;
      pendingPurgeRef.current = null;
      void api.purgeDeletedMessage(prevId);
    }

    try {
      await api.deleteMessage(message.id);
      setSelectedIds((prev) => {
        if (!prev.has(message.id)) return prev;
        const next = new Set(prev);
        next.delete(message.id);
        return next;
      });

      const timer = window.setTimeout(() => {
        pendingPurgeRef.current = null;
        void api.purgeDeletedMessage(message.id);
      }, 4200);

      pendingPurgeRef.current = { id: message.id, timer };

      showToast(
        "已删除",
        "default",
        {
          label: "撤销",
          onClick: () => {
            if (pendingPurgeRef.current?.id === message.id) {
              window.clearTimeout(pendingPurgeRef.current.timer);
              pendingPurgeRef.current = null;
            }
            void api
              .restoreDeletedMessage(message.id)
              .then(() => showToast("已恢复留言", "success", undefined, 1600))
              .catch(() => showToast("撤销失败", "error"));
          },
        },
        4000,
      );
    } catch (err) {
      showToast(typeof err === "string" ? err : "删除失败", "error");
    }
  };

  const selectedVisibleMessages = useMemo(
    () => visibleMessages.filter((m) => selectedIds.has(m.id)),
    [visibleMessages, selectedIds],
  );

  const handleBatchCopy = async () => {
    if (selectedVisibleMessages.length === 0) return;
    const text = formatMessagesForCopy(
      selectedVisibleMessages,
      settings.copy_format,
    );

    try {
      await api.copyToClipboard(text);
    } catch {
      showToast("写入剪贴板失败，未执行归档", "error");
      return;
    }

    const shouldAutoArchive =
      settings.auto_archive_after_copy && activeTab === "inbox";

    if (shouldAutoArchive) {
      const ids = selectedVisibleMessages.map((m) => m.id);
      try {
        await api.updateMessagesStatus(ids, "archived");
        setSelectedIds(new Set());
        showToast(
          `已复制 ${ids.length} 条并自动归档`,
          "success",
          undefined,
          2200,
        );
      } catch {
        showToast("已复制到剪贴板，但自动归档失败", "error", undefined, 3200);
      }
    } else {
      showToast(
        `已复制 ${selectedVisibleMessages.length} 条（${COPY_FORMAT_LABELS[settings.copy_format]}）`,
        "success",
        undefined,
        2000,
      );
    }
  };

  const handleBatchArchiveOrRestore = async () => {
    if (selectedVisibleMessages.length === 0) return;
    const ids = selectedVisibleMessages.map((m) => m.id);
    const nextStatus: MessageStatus =
      activeTab === "inbox" ? "archived" : "inbox";
    try {
      await api.updateMessagesStatus(ids, nextStatus);
      setSelectedIds(new Set());
      showToast(
        nextStatus === "archived"
          ? `已归档 ${ids.length} 条留言`
          : `已恢复 ${ids.length} 条到 Inbox`,
        "success",
        undefined,
        2000,
      );
    } catch (err) {
      showToast(typeof err === "string" ? err : "批量操作失败", "error");
    }
  };

  const handleSelectCopyFormat = async (fmt: CopyFormat) => {
    setFormatMenuOpen(false);
    if (fmt === settings.copy_format) return;
    try {
      await onUpdateSettings({ ...settings, copy_format: fmt });
    } catch {
      showToast("切换复制格式失败", "error");
    }
  };

  const handleMinimize = () => {
    void getCurrentWindow().minimize();
  };

  const handleClose = () => {
    void getCurrentWindow().close();
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#FAFAFA] dark:bg-[#121215] text-zinc-900 dark:text-zinc-100 border border-zinc-200/80 dark:border-white/[0.09] overflow-hidden">
      {/* Custom Draggable Title Bar */}
      <header
        data-tauri-drag-region
        className="h-10 flex-shrink-0 px-3.5 flex items-center justify-between border-b border-zinc-200/80 dark:border-white/[0.08] bg-white/80 dark:bg-[#16161B]/90"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 pointer-events-none"
        >
          <div className="w-5 h-5 rounded-md bg-indigo-600 dark:bg-indigo-500 flex items-center justify-center text-white shadow-xs">
            <Inbox className="w-3.5 h-3.5" strokeWidth={2.2} />
          </div>
          <span className="text-[13.5px] font-semibold tracking-tight text-zinc-800 dark:text-zinc-100">
            Thought Inbox
          </span>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            title="设置"
            className={`p-1.5 rounded-md transition ${
              showSettings
                ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400"
                : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.07]"
            }`}
          >
            <Settings className="w-3.5 h-3.5" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={handleMinimize}
            title="最小化"
            className="p-1.5 rounded-md text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.07] transition"
          >
            <Minus className="w-3.5 h-3.5" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={handleClose}
            title={settings.close_to_tray ? "隐藏到托盘" : "退出应用"}
            className="p-1.5 rounded-md text-zinc-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.9} />
          </button>
        </div>
      </header>

      {showSettings ? (
        <SettingsView
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          onBack={() => setShowSettings(false)}
          onShowToast={(msg, tone) => showToast(msg, tone)}
        />
      ) : (
        <>
          {/* Quick Input Box */}
          <MessageInput onSubmit={handleCreate} />

          {/* Tab Bar + Select All */}
          <div className="px-3.5 py-2 flex items-center justify-between border-b border-zinc-200/70 dark:border-white/[0.07] bg-zinc-50/70 dark:bg-white/[0.015]">
            <div className="inline-flex p-0.5 rounded-md bg-zinc-200/70 dark:bg-white/[0.06]">
              <button
                type="button"
                onClick={() => handleTabChange("inbox")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-medium transition ${
                  activeTab === "inbox"
                    ? "bg-white dark:bg-[#25252D] text-zinc-900 dark:text-zinc-100 shadow-xs"
                    : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <span>Inbox</span>
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                  {inboxCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleTabChange("archived")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-medium transition ${
                  activeTab === "archived"
                    ? "bg-white dark:bg-[#25252D] text-zinc-900 dark:text-zinc-100 shadow-xs"
                    : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <span>Archived</span>
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                  {archivedCount}
                </span>
              </button>
            </div>

            {visibleMessages.length > 0 && (
              <button
                type="button"
                onClick={handleToggleSelectAll}
                className="text-[12px] text-zinc-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition"
              >
                {allVisibleSelected ? "取消全选" : "全选"}
              </button>
            )}
          </div>

          {/* Message List */}
          <MessageList
            messages={visibleMessages}
            activeTab={activeTab}
            selectedIds={selectedIds}
            quickShortcut={settings.quick_capture_shortcut}
            onToggleCheck={handleToggleCheck}
            onCopySingle={(m) => void handleCopySingle(m)}
            onUpdate={handleUpdate}
            onArchiveToggle={(m) => void handleArchiveToggle(m)}
            onDelete={(m) => void handleDelete(m)}
          />

          {/* Bottom Batch Action Bar */}
          <footer className="h-12 flex-shrink-0 px-3.5 flex items-center justify-between border-t border-zinc-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-[#16161B]/95">
            <div className="flex items-center gap-2 text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              <span>已选择 {selectedVisibleMessages.length} 条</span>
              {selectedVisibleMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition"
                >
                  取消
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Batch Archive / Restore */}
              <button
                type="button"
                disabled={selectedVisibleMessages.length === 0}
                onClick={() => void handleBatchArchiveOrRestore()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[12px] font-medium border border-zinc-200 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-35 disabled:pointer-events-none transition"
              >
                {activeTab === "inbox" ? (
                  <>
                    <Archive className="w-3.5 h-3.5" />
                    归档
                  </>
                ) : (
                  <>
                    <ArchiveRestore className="w-3.5 h-3.5" />
                    恢复
                  </>
                )}
              </button>

              {/* Split Copy Button + Format Picker */}
              <div ref={formatMenuRef} className="relative inline-flex">
                <button
                  type="button"
                  disabled={selectedVisibleMessages.length === 0}
                  onClick={() => void handleBatchCopy()}
                  className="inline-flex items-center gap-1.5 pl-2.5 pr-2 py-1.5 rounded-l-md bg-indigo-600 hover:bg-indigo-500 text-white text-[12px] font-medium disabled:opacity-35 disabled:pointer-events-none transition"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>复制</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFormatMenuOpen((v) => !v)}
                  title={`当前格式：${COPY_FORMAT_LABELS[settings.copy_format]}`}
                  className="px-1.5 py-1.5 rounded-r-md bg-indigo-600 hover:bg-indigo-500 border-l border-indigo-400/40 text-white transition"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {formatMenuOpen && (
                  <div className="absolute right-0 bottom-full mb-1.5 w-36 py-1 rounded-lg bg-white dark:bg-[#1E1E25] border border-zinc-200 dark:border-white/[0.1] shadow-lg z-40">
                    <div className="px-2.5 py-1 text-[10.5px] font-medium text-zinc-400 dark:text-zinc-500">
                      复制格式
                    </div>
                    {(["numbered", "plain", "ai_prompt"] as CopyFormat[]).map(
                      (fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => void handleSelectCopyFormat(fmt)}
                          className="w-full px-2.5 py-1.5 text-left text-[12px] flex items-center justify-between text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition"
                        >
                          <span>{COPY_FORMAT_LABELS[fmt]}</span>
                          {settings.copy_format === fmt && (
                            <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          )}
                        </button>
                      ),
                    )}
                  </div>
                )}
              </div>
            </div>
          </footer>
        </>
      )}

      <Toast toast={toast} />
    </div>
  );
}
