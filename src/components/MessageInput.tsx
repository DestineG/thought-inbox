import React, { useEffect, useRef, useState } from "react";
import { CornerDownLeft } from "lucide-react";
import { isImeComposing } from "../lib/format";

interface MessageInputProps {
  onSubmit: (content: string) => Promise<void>;
  placeholder?: string;
}

export function MessageInput({
  onSubmit,
  placeholder = "有什么新想法？按 Enter 保存，Shift+Enter 换行...",
}: MessageInputProps) {
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [value]);

  const handleSave = async () => {
    const trimmed = value.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
      setValue("");
    } catch {
      // Preserve input on failure; parent shows error toast
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSave();
    }
  };

  const canSubmit = value.trim().length > 0 && !submitting;

  return (
    <div className="px-3.5 pt-3 pb-2.5 border-b border-zinc-200/80 dark:border-white/[0.08]">
      <div className="relative rounded-lg bg-white dark:bg-[#1B1B1F] border border-zinc-200 dark:border-white/[0.09] focus-within:border-indigo-500/70 dark:focus-within:border-indigo-400/70 focus-within:ring-2 focus-within:ring-indigo-500/15 transition">
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full resize-none bg-transparent px-3 py-2.5 pr-10 text-[13.5px] leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none select-text"
        />
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={!canSubmit}
          title="保存 (Enter)"
          className="absolute right-2 bottom-2 p-1.5 rounded-md text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none transition"
        >
          <CornerDownLeft className="w-3.5 h-3.5" strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
