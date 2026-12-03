export type ThemeMode = "system" | "light" | "dark";
export type CopyFormat = "numbered" | "plain" | "ai_prompt";

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AppSettings {
  launch_at_startup: boolean;
  close_to_tray: boolean;
  theme: ThemeMode;
  quick_capture_shortcut: string;
  open_main_shortcut: string;
  auto_hide_after_save: boolean;
  quick_capture_always_on_top: boolean;
  auto_archive_after_copy: boolean;
  copy_format: CopyFormat;
  main_window_bounds: WindowBounds | null;
}

export interface ShortcutRegistrationStatus {
  quick_capture_shortcut: string;
  open_main_shortcut: string;
  quick_capture_error: string | null;
  open_main_error: string | null;
}

export const DEFAULT_QUICK_CAPTURE_SHORTCUT = "Ctrl+Alt+Space";
