import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "./lib/api";
import { MainView } from "./views/MainView";
import { QuickCaptureView } from "./views/QuickCaptureView";
import {
  DEFAULT_QUICK_CAPTURE_SHORTCUT,
  type AppSettings,
  type ThemeMode,
} from "./types/settings";

const FALLBACK_SETTINGS: AppSettings = {
  launch_at_startup: false,
  close_to_tray: true,
  theme: "system",
  quick_capture_shortcut: DEFAULT_QUICK_CAPTURE_SHORTCUT,
  open_main_shortcut: "",
  auto_hide_after_save: true,
  quick_capture_always_on_top: true,
  auto_archive_after_copy: false,
  copy_format: "numbered",
  main_window_bounds: null,
};

function applyTheme(mode: ThemeMode) {
  const root = document.documentElement;
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const shouldBeDark = mode === "dark" || (mode === "system" && prefersDark);
  root.classList.toggle("dark", shouldBeDark);
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(FALLBACK_SETTINGS);

  const isQuickCapture =
    new URLSearchParams(window.location.search).get("window") ===
    "quick-capture";

  useEffect(() => {
    api
      .getSettings()
      .then((s) => setSettings(s))
      .catch(() => {});

    let unlisten: (() => void) | undefined;
    listen<AppSettings>("settings-updated", (event) => {
      setSettings(event.payload);
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    applyTheme(settings.theme);
    if (settings.theme !== "system") return;

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => applyTheme("system");
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [settings.theme]);

  const handleUpdateSettings = useCallback(async (next: AppSettings) => {
    const saved = await api.updateSettings(next);
    setSettings(saved);
  }, []);

  if (isQuickCapture) {
    return <QuickCaptureView settings={settings} />;
  }

  return (
    <MainView settings={settings} onUpdateSettings={handleUpdateSettings} />
  );
}
