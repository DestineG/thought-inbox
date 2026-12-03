import React, { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import type { Message } from "../types/message";
import {
  formatFullTime,
  formatShortTime,
  isImeComposing,
} from "../lib/format";

interface MessageItemProps {
  message: Message;
  checked: boolean;
  onToggleCheck: (id: string) => void;
  onCopySingle: (message: Message) => void;
  onUpdate: (id: string, content: string) => Promise<void>;
  onArchiveToggle: (message: Message) => void;
  onDelete: (message: Message) => void;
}

export function MessageItem({
  message,
  checked,
  onToggleCheck,
  onCopySingle,
  onUpdate,
  onArchiveToggle,
  onDelete,
}: MessageItemProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const editRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (editing && editRef.current) {
      const el = editRef.current;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
    }
  }, [editing]);

  useEffect(() => {
    if (!editing || !editRef.current) return;
    editRef.current.style.height = "auto";
    editRef.current.style.height = `${Math.min(editRef.current.scrollHeight, 220)}px`;
  }, [draft, editing]);

  const startEdit = () => {
    setDraft(message.content);
    setEditing(true);
  };

  const cancelEdit = () => {
    setDraft(message.content);
    setEditing(false);
  };

  const saveEdit = async () => {
    const trimmed = draft.trim();
    if (!trimmed || saving) return;
    if (trimmed === message.content) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onUpdate(message.id, trimmed);
      setEditing(false);
    } catch {
      // Keep edit draft open so user does not lose edits
    } finally {
      setSaving(false);
    }
  };

  const handleEditKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      cancelEdit();
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void saveEdit();
    }
  };

  const lineCount = message.content.split("\n").length;
  const isLong = lineCount > 5 || message.content.length > 220;

  return (
    <div
      className={`group relative flex items-start gap-2.5 px-3.5 py-2.5 border-b border-zinc-200/60 dark:border-white/[0.05] transition-colors ${
        checked
          ? "bg-indigo-50/70 dark:bg-indigo-500/[0.09]"
          : "hover:bg-zinc-100/75 dark:hover:bg-white/[0.03]"
      }`}
    >
      {/* Checkbox */}
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={() => onToggleCheck(message.id)}
        className={`mt-0.5 flex-shrink-0 w-4 h-4 rounded-[4px] border flex items-center justify-center transition ${
          checked
            ? "bg-indigo-600 dark:bg-indigo-500 border-indigo-600 dark:border-indigo-500 text-white"
            : "border-zinc-300 dark:border-zinc-600 bg-white dark:bg-transparent hover:border-indigo-500 dark:hover:border-indigo-400"
        }`}
      >
        {checked && <Check className="w-3 h-3" strokeWidth={2.75} />}
      </button>

      {/* Content */}
      <div className="min-w-0 flex-1">
        {editing ? (
          <div className="space-y-1.5">
            <textarea
              ref={editRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleEditKeyDown}
              className="w-full resize-none rounded-md bg-white dark:bg-[#1B1B1F] border border-indigo-500/70 px-2.5 py-1.5 text-[13.5px] leading-relaxed text-zinc-900 dark:text-zinc-100 focus:outline-none select-text"
            />
            <div className="flex items-center justify-between text-[11px] text-zinc-400 dark:text-zinc-500">
              <span>Enter 保存 · Shift+Enter 换行 · Esc 取消</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-white/[0.08]"
                >
                  <X className="w-3 h-3" />
                  取消
                </button>
                <button
                  type="button"
                  disabled={!draft.trim() || saving}
                  onClick={() => void saveEdit()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                >
                  <Check className="w-3 h-3" />
                  保存
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div
              onDoubleClick={startEdit}
              className={`text-[13.5px] leading-relaxed text-zinc-800 dark:text-zinc-100 whitespace-pre-wrap break-words select-text ${
                isLong && !expanded ? "line-clamp-5" : ""
              }`}
            >
              {message.content}
            </div>
            <div className="mt-1 flex items-center gap-2.5 text-[11.5px] text-zinc-400 dark:text-zinc-500 tabular-nums">
              <span title={`创建于 ${formatFullTime(message.created_at)}`}>
                {formatShortTime(message.created_at)}
              </span>
              {message.updated_at !== message.created_at && (
                <span
                  className="text-[11px] text-zinc-400/80 dark:text-zinc-500/80"
                  title={`修改于 ${formatFullTime(message.updated_at)}`}
                >
                  已编辑
                </span>
              )}
              {isLong && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="text-indigo-600/85 dark:text-indigo-400/85 hover:underline"
                >
                  {expanded ? "收起" : "展开"}
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Hover Floating Actions */}
      {!editing && (
        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity absolute right-2.5 top-2 flex items-center gap-0.5 px-1 py-0.5 rounded-md bg-white/95 dark:bg-[#1E1E24]/95 border border-zinc-200/90 dark:border-white/[0.09] shadow-sm">
          <button
            type="button"
            onClick={() => onCopySingle(message)}
            title="复制单条"
            className="p-1 rounded text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.08] transition"
          >
            <Copy className="w-3.5 h-3.5" strokeWidth={1.8} />
          </button>
          <button
            type="button"
            onClick={startEdit}
            title="编辑"
            className="p-1 rounded text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.08] transition"
          >
            <Pencil className="w-3.5 h-3.5" strokeWidth={1.8} />
          </button>
          <button
            type="button"
            onClick={() => onArchiveToggle(message)}
            title={message.status === "inbox" ? "归档" : "恢复到 Inbox"}
            className="p-1 rounded text-zinc-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-white/[0.08] transition"
          >
            {message.status === "inbox" ? (
              <Archive className="w-3.5 h-3.5" strokeWidth={1.8} />
            ) : (
              <ArchiveRestore className="w-3.5 h-3.5" strokeWidth={1.8} />
            )}
          </button>
          <button
            type="button"
            onClick={() => onDelete(message)}
            title="删除"
            className="p-1 rounded text-zinc-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.8} />
          </button>
        </div>
      )}
    </div>
  );
}
