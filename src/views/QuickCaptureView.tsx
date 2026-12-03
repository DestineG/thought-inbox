import React, { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Check, CornerDownLeft } from "lucide-react";
import { api } from "../lib/api";
import { isImeComposing } from "../lib/format";
import type { AppSettings } from "../types/settings";

interface QuickCaptureViewProps {
  settings: AppSettings;
}

export function QuickCaptureView({ settings }: QuickCaptureViewProps) {
  const [value, setValue] = useState("");
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const valueRef = useRef(value);
  const savingRef = useRef(saving);
  const shownAtRef = useRef<number>(Date.now());

  valueRef.current = value;
  savingRef.current = saving;

  const focusInput = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, []);

  // Load persisted draft on startup
  useEffect(() => {
    let active = true;
    api
      .getDraft()
      .then((draft) => {
        if (active && draft) {
          setValue(draft);
          setHasRestoredDraft(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Adjust textarea & window height dynamically as content grows
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const textHeight = Math.min(Math.max(el.scrollHeight, 54), 220);
    el.style.height = `${textHeight}px`;
    const totalHeight = Math.min(Math.max(textHeight + 76, 132), 312);
    void api.resizeQuickCapture(totalHeight);
  }, [value, error]);

  const hideAndPreserveDraft = useCallback(async () => {
    if (savingRef.current) return;
    setError(null);
    setSavedFeedback(false);
    try {
      await api.saveDraft(valueRef.current);
    } catch {
      // Ignore draft disk error, in-memory state is still preserved
    }
    await api.hideQuickCapture();
  }, []);

  // Listen for show event from Rust to focus immediately and apply blur cooldown
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen("quick-capture-shown", () => {
      shownAtRef.current = Date.now();
      setError(null);
      setSavedFeedback(false);
      setHasRestoredDraft(valueRef.current.trim().length > 0);
      requestAnimationFrame(() => {
        focusInput();
        setTimeout(focusInput, 40);
      });
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, [focusInput]);

  // Auto-hide on genuine window blur (with 220ms cooldown after show to avoid Windows focus jitter)
  useEffect(() => {
    const onBlur = () => {
      if (savingRef.current) return;
      if (Date.now() - shownAtRef.current < 220) return;
      void hideAndPreserveDraft();
    };

    const onFocus = () => {
      focusInput();
    };

    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, [focusInput, hideAndPreserveDraft]);

  const handleSave = async () => {
    const trimmed = valueRef.current.trim();
    if (!trimmed || savingRef.current) return;

    setSaving(true);
    savingRef.current = true;
    setError(null);

    try {
      await api.createMessage(trimmed);
      setValue("");
      valueRef.current = "";
      setHasRestoredDraft(false);
      await api.saveDraft("").catch(() => {});
      setSavedFeedback(true);

      if (settings.auto_hide_after_save) {
        setTimeout(() => {
          setSavedFeedback(false);
          savingRef.current = false;
          setSaving(false);
          void api.hideQuickCapture();
        }, 180);
      } else {
        setTimeout(() => setSavedFeedback(false), 1200);
        savingRef.current = false;
        setSaving(false);
        focusInput();
      }
    } catch (err) {
      savingRef.current = false;
      setSaving(false);
      setError(typeof err === "string" ? err : "保存失败，已保留当前输入");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isImeComposing(e)) return;

    if (e.key === "Escape") {
      e.preventDefault();
      void hideAndPreserveDraft();
      return;
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSave();
    }
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#FAFAFA] dark:bg-[#141418] text-zinc-900 dark:text-zinc-100 border border-zinc-200/90 dark:border-white/[0.11] overflow-hidden">
      {/* Main Input Area */}
      <div className="flex-1 flex flex-col px-4 pt-3.5 pb-2">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
            if (savedFeedback) setSavedFeedback(false);
          }}
          onKeyDown={handleKeyDown}
          placeholder="记下此刻的想法..."
          spellCheck={false}
          className="w-full resize-none bg-transparent text-[14.5px] leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none select-text"
        />
        {error && (
          <p className="mt-1 text-[11.5px] text-red-500 dark:text-red-400 truncate">
            {error}
          </p>
        )}
      </div>

      {/* Micro Footer */}
      <div className="h-9 px-4 flex items-center justify-between border-t border-zinc-200/80 dark:border-white/[0.07] bg-zinc-100/60 dark:bg-white/[0.02] text-[11.5px] text-zinc-400 dark:text-zinc-500">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded bg-zinc-200/80 dark:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 font-mono text-[10.5px]">
              Enter
            </kbd>
            保存
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded bg-zinc-200/80 dark:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 font-mono text-[10.5px]">
              Shift+Enter
            </kbd>
            换行
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1 py-0.5 rounded bg-zinc-200/80 dark:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 font-mono text-[10.5px]">
              Esc
            </kbd>
            隐藏
          </span>
        </div>

        <div className="flex items-center gap-2">
          {savedFeedback ? (
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
              <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
              已保存
            </span>
          ) : hasRestoredDraft && value.trim().length > 0 ? (
            <span className="text-[11px] text-amber-600/90 dark:text-amber-400/85">
              草稿已恢复
            </span>
          ) : null}

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void handleSave()}
            disabled={!value.trim() || saving}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11.5px] font-medium disabled:opacity-35 disabled:pointer-events-none transition"
          >
            <CornerDownLeft className="w-3 h-3" />
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
