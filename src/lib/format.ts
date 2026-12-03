import type React from "react";
import type { Message } from "../types/message";
import type { CopyFormat } from "../types/settings";

export const COPY_FORMAT_LABELS: Record<CopyFormat, string> = {
  numbered: "编号列表",
  plain: "纯文本",
  ai_prompt: "AI Prompt",
};

/**
 * Formats selected messages for batch copy.
 * Always sorts chronologically (oldest first) with stable id tie-breaker.
 */
export function formatMessagesForCopy(
  messages: Message[],
  format: CopyFormat,
): string {
  const ordered = [...messages].sort((a, b) => {
    const cmp = a.created_at.localeCompare(b.created_at);
    return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
  });

  if (format === "plain") {
    return ordered.map((m) => m.content).join("\n\n");
  }

  const numbered = ordered
    .map((m, idx) => `${idx + 1}. ${m.content}`)
    .join("\n");

  if (format === "numbered") {
    return numbered;
  }

  return `我在之前的工作过程中记录了以下几个想法，\n请逐条与我讨论：\n\n${numbered}`;
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const now = new Date();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const timeStr = `${hh}:${mm}`;

  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    return timeStr;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return `昨天 ${timeStr}`;
  }

  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  if (date.getFullYear() === now.getFullYear()) {
    return `${month}-${day} ${timeStr}`;
  }
  return `${date.getFullYear()}-${month}-${day} ${timeStr}`;
}

export function formatFullTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/**
 * Reliable IME composition check for Windows Chinese Pinyin / Japanese / Korean IMEs.
 */
export function isImeComposing(e: React.KeyboardEvent): boolean {
  const native = e.nativeEvent as KeyboardEvent;
  return Boolean(
    native.isComposing || native.keyCode === 229 || e.key === "Process",
  );
}

/**
 * Converts a KeyboardEvent into a Tauri global-shortcut compatible string, e.g. "Ctrl+Alt+Space".
 * Returns null if only modifiers are pressed or key is unsupported.
 */
export function keyboardEventToShortcut(e: React.KeyboardEvent): string | null {
  const ignoredKeys = new Set([
    "Control",
    "Alt",
    "Shift",
    "Meta",
    "OS",
    "Process",
    "Dead",
    "Unidentified",
  ]);
  if (ignoredKeys.has(e.key)) {
    return null;
  }

  const modifiers: string[] = [];
  if (e.ctrlKey) modifiers.push("Ctrl");
  if (e.altKey) modifiers.push("Alt");
  if (e.shiftKey) modifiers.push("Shift");
  if (e.metaKey) modifiers.push("Super");

  // Require at least one modifier for global shortcuts (except F1-F12)
  const code = e.code;
  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(code);
  if (modifiers.length === 0 && !isFunctionKey) {
    return null;
  }

  let keyName: string | null = null;
  if (code === "Space") {
    keyName = "Space";
  } else if (/^Key[A-Z]$/.test(code)) {
    keyName = code.slice(3);
  } else if (/^Digit[0-9]$/.test(code)) {
    keyName = code.slice(5);
  } else if (isFunctionKey) {
    keyName = code;
  } else {
    const map: Record<string, string> = {
      Backquote: "`",
      Minus: "-",
      Equal: "=",
      BracketLeft: "[",
      BracketRight: "]",
      Backslash: "\\",
      Semicolon: ";",
      Quote: "'",
      Comma: ",",
      Period: ".",
      Slash: "/",
      Tab: "Tab",
      Enter: "Enter",
      Backspace: "Backspace",
      Insert: "Insert",
      Delete: "Delete",
      Home: "Home",
      End: "End",
      PageUp: "PageUp",
      PageDown: "PageDown",
      ArrowUp: "Up",
      ArrowDown: "Down",
      ArrowLeft: "Left",
      ArrowRight: "Right",
    };
    keyName = map[code] ?? null;
  }

  if (!keyName) return null;
  return [...modifiers, keyName].join("+");
}
