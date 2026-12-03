import React, { useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  FolderOpen,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { COPY_FORMAT_LABELS, keyboardEventToShortcut } from "../lib/format";
import {
  DEFAULT_QUICK_CAPTURE_SHORTCUT,
  type AppSettings,
  type CopyFormat,
  type ShortcutRegistrationStatus,
  type ThemeMode,
} from "../types/settings";

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onBack: () => void;
  onShowToast: (
    message: string,
    tone?: "default" | "success" | "error",
  ) => void;
}

type RecordingField = "quick" | "main" | null;

const COPY_PREVIEW: Record<CopyFormat, string> = {
  numbered: "1. 研究 GDN 的 Chunk 计算\n2. 了解 Agent 上下文压缩机制",
  plain: "研究 GDN 的 Chunk 计算\n\n了解 Agent 上下文压缩机制",
  ai_prompt:
    "我在之前的工作过程中记录了以下几个想法，\n请逐条与我讨论：\n\n1. 研究 GDN 的 Chunk 计算",
};

export function SettingsView({
  settings,
  onUpdateSettings,
  onBack,
  onShowToast,
}: SettingsViewProps) {
  const [recording, setRecording] = useState<RecordingField>(null);
  const [shortcutStatus, setShortcutStatus] =
    useState<ShortcutRegistrationStatus | null>(null);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const [dataDir, setDataDir] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const refreshMeta = async () => {
    try {
      const [status, dir] = await Promise.all([
        api.getShortcutStatus(),
        api.getDataDir(),
      ]);
      setShortcutStatus(status);
      setDataDir(dir);
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    void refreshMeta();
  }, []);

  const patchSettings = async (partial: Partial<AppSettings>) => {
    setShortcutError(null);
    try {
      await onUpdateSettings({ ...settings, ...partial });
      const status = await api.getShortcutStatus().catch(() => null);
      if (status) setShortcutStatus(status);
    } catch (err) {
      const msg = typeof err === "string" ? err : "保存设置失败";
      if (
        partial.quick_capture_shortcut !== undefined ||
        partial.open_main_shortcut !== undefined
      ) {
        setShortcutError(msg);
      } else {
        onShowToast(msg, "error");
      }
    }
  };

  const handleShortcutKeyDown = async (
    field: "quick" | "main",
    e: React.KeyboardEvent,
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (e.key === "Escape") {
      setRecording(null);
      return;
    }

    const combo = keyboardEventToShortcut(e);
    if (!combo) return;

    setRecording(null);
    if (field === "quick") {
      await patchSettings({ quick_capture_shortcut: combo });
    } else {
      await patchSettings({ open_main_shortcut: combo });
    }
  };

  const handleOpenDataDir = async () => {
    try {
      await api.openDataDir();
    } catch (err) {
      onShowToast(typeof err === "string" ? err : "打开数据目录失败", "error");
    }
  };

  const handleExport = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const dest = await save({
        title: "导出全部留言",
        defaultPath: "thought-inbox-export.json",
        filters: [{ name: "JSON 文件", extensions: ["json"] }],
      });
      if (!dest) return;
      const count = await api.exportMessages(dest);
      onShowToast(`已导出 ${count} 条留言`, "success");
    } catch (err) {
      onShowToast(typeof err === "string" ? err : "导出失败", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const selected = await open({
        title: "导入留言 JSON",
        multiple: false,
        filters: [{ name: "JSON 文件", extensions: ["json"] }],
      });
      if (!selected || Array.isArray(selected)) return;
      const res = await api.importMessages(selected);
      onShowToast(
        `导入完成：新增 ${res.imported} 条，跳过重复 ${res.skipped} 条${
          res.failed > 0 ? `，无效 ${res.failed} 条` : ""
        }`,
        res.imported > 0 ? "success" : "default",
      );
    } catch (err) {
      onShowToast(typeof err === "string" ? err : "导入失败", "error");
    } finally {
      setBusy(false);
    }
  };

  const activeStartupShortcutError =
    shortcutError ||
    shortcutStatus?.quick_capture_error ||
    shortcutStatus?.open_main_error;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Sub-header */}
      <div className="px-3.5 py-2.5 flex items-center gap-2 border-b border-zinc-200/80 dark:border-white/[0.08]">
        <button
          type="button"
          onClick={onBack}
          className="p-1 -ml-1 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-white/[0.07] transition"
          title="返回留言板"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <span className="text-[13.5px] font-semibold text-zinc-800 dark:text-zinc-100">
          设置
        </span>
      </div>

      {/* Scrollable Sections */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
        {/* 1. 通用设置 */}
        <Section title="通用设置">
          <ToggleRow
            label="开机自启动"
            description="Windows 登录后自动在托盘运行"
            checked={settings.launch_at_startup}
            onChange={(v) => void patchSettings({ launch_at_startup: v })}
          />
          <ToggleRow
            label="关闭窗口时隐藏到托盘"
            description="关闭此项后，点击关闭按钮将彻底退出应用"
            checked={settings.close_to_tray}
            onChange={(v) => void patchSettings({ close_to_tray: v })}
          />
          <div className="flex items-center justify-between py-2">
            <div>
              <div className="text-[13px] font-medium text-zinc-800 dark:text-zinc-100">
                界面主题
              </div>
            </div>
            <div className="inline-flex p-0.5 rounded-md bg-zinc-200/70 dark:bg-white/[0.06]">
              {(
                [
                  ["system", "跟随系统"],
                  ["light", "浅色"],
                  ["dark", "深色"],
                ] as [ThemeMode, string][]
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => void patchSettings({ theme: mode })}
                  className={`px-2.5 py-1 rounded text-[12px] font-medium transition ${
                    settings.theme === mode
                      ? "bg-white dark:bg-[#2A2A32] text-zinc-900 dark:text-zinc-100 shadow-xs"
                      : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </Section>

        {/* 2. 快捷键设置 */}
        <Section title="全局快捷键">
          {activeStartupShortcutError && (
            <div className="mb-2 flex items-start gap-2 p-2 rounded-md bg-amber-500/10 border border-amber-500/25 text-[12px] text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              <span>{activeStartupShortcutError}</span>
            </div>
          )}

          {/* Quick capture shortcut */}
          <div className="flex items-center justify-between py-2 gap-2">
            <div>
              <div className="text-[13px] font-medium text-zinc-800 dark:text-zinc-100">
                快速记录
              </div>
              <div className="text-[11.5px] text-zinc-400 dark:text-zinc-500">
                全局唤起快速记录窗口
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setRecording(recording === "quick" ? null : "quick")
                }
                onKeyDown={(e) => {
                  if (recording === "quick")
                    void handleShortcutKeyDown("quick", e);
                }}
                onBlur={() => {
                  if (recording === "quick") setRecording(null);
                }}
                className={`min-w-[126px] px-2.5 py-1 rounded-md border text-[12px] font-mono text-center transition ${
                  recording === "quick"
                    ? "border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"
                    : "border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#1B1B1F] text-zinc-700 dark:text-zinc-200 hover:border-zinc-300 dark:hover:border-white/20"
                }`}
              >
                {recording === "quick"
                  ? "请按下组合键..."
                  : settings.quick_capture_shortcut || "未设置"}
              </button>
              <button
                type="button"
                title={`恢复默认 (${DEFAULT_QUICK_CAPTURE_SHORTCUT})`}
                onClick={() =>
                  void patchSettings({
                    quick_capture_shortcut: DEFAULT_QUICK_CAPTURE_SHORTCUT,
                  })
                }
                className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Open main shortcut */}
          <div className="flex items-center justify-between py-2 gap-2">
            <div>
              <div className="text-[13px] font-medium text-zinc-800 dark:text-zinc-100">
                打开主留言板
              </div>
              <div className="text-[11.5px] text-zinc-400 dark:text-zinc-500">
                默认不启用，点击后按键设置
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setRecording(recording === "main" ? null : "main")
                }
                onKeyDown={(e) => {
                  if (recording === "main")
                    void handleShortcutKeyDown("main", e);
                }}
                onBlur={() => {
                  if (recording === "main") setRecording(null);
                }}
                className={`min-w-[126px] px-2.5 py-1 rounded-md border text-[12px] font-mono text-center transition ${
                  recording === "main"
                    ? "border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"
                    : "border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#1B1B1F] text-zinc-700 dark:text-zinc-200 hover:border-zinc-300 dark:hover:border-white/20"
                }`}
              >
                {recording === "main"
                  ? "请按下组合键..."
                  : settings.open_main_shortcut || "未启用"}
              </button>
              {settings.open_main_shortcut && (
                <button
                  type="button"
                  title="清除快捷键"
                  onClick={() => void patchSettings({ open_main_shortcut: "" })}
                  className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </Section>

        {/* 3. 快速记录与复制 */}
        <Section title="快速记录与复制">
          <ToggleRow
            label="保存后自动隐藏"
            description="快速记录窗口保存成功后立即返回原界面"
            checked={settings.auto_hide_after_save}
            onChange={(v) => void patchSettings({ auto_hide_after_save: v })}
          />
          <ToggleRow
            label="快速记录窗口置顶"
            description="保持快速记录窗口显示在其他应用上方"
            checked={settings.quick_capture_always_on_top}
            onChange={(v) =>
              void patchSettings({ quick_capture_always_on_top: v })
            }
          />
          <ToggleRow
            label="复制后自动归档"
            description="批量复制成功后自动将对应留言移至 Archived"
            checked={settings.auto_archive_after_copy}
            onChange={(v) => void patchSettings({ auto_archive_after_copy: v })}
          />
          <div className="py-2 space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-medium text-zinc-800 dark:text-zinc-100">
                默认复制格式
              </div>
              <div className="inline-flex p-0.5 rounded-md bg-zinc-200/70 dark:bg-white/[0.06]">
                {(["numbered", "plain", "ai_prompt"] as CopyFormat[]).map(
                  (fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => void patchSettings({ copy_format: fmt })}
                      className={`px-2 py-1 rounded text-[11.5px] font-medium transition ${
                        settings.copy_format === fmt
                          ? "bg-white dark:bg-[#2A2A32] text-zinc-900 dark:text-zinc-100 shadow-xs"
                          : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                      }`}
                    >
                      {COPY_FORMAT_LABELS[fmt]}
                    </button>
                  ),
                )}
              </div>
            </div>
            <pre className="p-2.5 rounded-md bg-zinc-100/90 dark:bg-white/[0.03] border border-zinc-200/70 dark:border-white/[0.06] text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400 whitespace-pre-wrap font-mono">
              {COPY_PREVIEW[settings.copy_format]}
            </pre>
          </div>
        </Section>

        {/* 4. 数据管理 */}
        <Section title="数据管理">
          {dataDir && (
            <div className="py-1.5 text-[11.5px] text-zinc-400 dark:text-zinc-500 break-all select-text">
              存储路径：{dataDir}
            </div>
          )}
          <div className="pt-1.5 pb-1 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleOpenDataDir()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12px] font-medium bg-white dark:bg-[#1B1B1F] border border-zinc-200 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              打开数据目录
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12px] font-medium bg-white dark:bg-[#1B1B1F] border border-zinc-200 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition"
            >
              <Download className="w-3.5 h-3.5" />
              导出全部留言
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleImport()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12px] font-medium bg-white dark:bg-[#1B1B1F] border border-zinc-200 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition"
            >
              <Upload className="w-3.5 h-3.5" />
              导入留言
            </button>
          </div>
        </Section>
      </div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h2 className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
        {title}
      </h2>
      <div className="px-3 py-1 rounded-lg bg-white dark:bg-[#18181D] border border-zinc-200/80 dark:border-white/[0.07] divide-y divide-zinc-200/60 dark:divide-white/[0.05]">
        {children}
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between py-2 gap-3">
      <div>
        <div className="text-[13px] font-medium text-zinc-800 dark:text-zinc-100">
          {label}
        </div>
        <div className="text-[11.5px] text-zinc-400 dark:text-zinc-500">
          {description}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 flex-shrink-0 rounded-full transition-colors ${
          checked ? "bg-indigo-600 dark:bg-indigo-500" : "bg-zinc-300 dark:bg-zinc-700"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
            checked ? "translate-x-4.5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}
