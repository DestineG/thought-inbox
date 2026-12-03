use crate::settings::{SettingsStore, WindowBounds};
use serde::Serialize;
use std::str::FromStr;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Size, WebviewWindow};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub const MAIN_WINDOW_LABEL: &str = "main";
pub const QUICK_CAPTURE_WINDOW_LABEL: &str = "quick-capture";

#[derive(Debug, Clone, Default, Serialize)]
pub struct ShortcutRegistrationStatus {
    pub quick_capture_shortcut: String,
    pub open_main_shortcut: String,
    pub quick_capture_error: Option<String>,
    pub open_main_error: Option<String>,
}

pub struct ShortcutManagerState {
    pub quick_capture: Option<Shortcut>,
    pub open_main: Option<Shortcut>,
    pub status: ShortcutRegistrationStatus,
}

impl Default for ShortcutManagerState {
    fn default() -> Self {
        Self {
            quick_capture: None,
            open_main: None,
            status: ShortcutRegistrationStatus::default(),
        }
    }
}

pub fn normalize_shortcut(s: &str) -> String {
    s.trim()
        .split('+')
        .map(|part| part.trim().to_lowercase())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("+")
}

pub fn position_quick_capture_on_cursor_monitor(app: &AppHandle, win: &WebviewWindow) {
    let monitor = win
        .cursor_position()
        .ok()
        .and_then(|pos| app.monitor_from_point(pos.x, pos.y).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());

    let Some(mon) = monitor else {
        let _ = win.center();
        return;
    };

    let work = mon.work_area();
    let win_size = win
        .outer_size()
        .unwrap_or(PhysicalSize::new(
            (520.0 * mon.scale_factor()) as u32,
            (148.0 * mon.scale_factor()) as u32,
        ));

    let work_w = work.size.width as i32;
    let work_h = work.size.height as i32;
    let w = win_size.width as i32;
    let h = win_size.height as i32;

    let mut x = work.position.x + (work_w - w) / 2;
    let mut y = work.position.y + ((work_h as f64) * 0.24) as i32;

    // Clamp to visible work area
    let max_x = work.position.x + (work_w - w).max(0);
    let max_y = work.position.y + (work_h - h).max(0);
    x = x.clamp(work.position.x, max_x);
    y = y.clamp(work.position.y, max_y);

    let _ = win.set_position(PhysicalPosition::new(x, y));
}

pub fn show_quick_capture(app: &AppHandle) {
    let always_on_top = app
        .try_state::<Mutex<SettingsStore>>()
        .and_then(|s| s.lock().ok().map(|g| g.settings.quick_capture_always_on_top))
        .unwrap_or(true);

    if let Some(win) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
        let _ = win.set_always_on_top(always_on_top);
        position_quick_capture_on_cursor_monitor(app, &win);
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        let _ = win.emit("quick-capture-shown", ());
    }
}

pub fn hide_quick_capture(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
        let _ = win.hide();
    }
}

pub fn resize_quick_capture_height(app: &AppHandle, logical_height: f64) {
    if let Some(win) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
        let clamped = logical_height.clamp(124.0, 320.0);
        let _ = win.set_size(Size::Logical(LogicalSize::new(520.0, clamped)));
    }
}

fn is_bounds_visible_on_any_monitor(app: &AppHandle, bounds: WindowBounds) -> bool {
    let Ok(monitors) = app.available_monitors() else {
        return false;
    };
    let bx1 = bounds.x;
    let by1 = bounds.y;
    let bx2 = bounds.x + bounds.width as i32;
    let by2 = bounds.y + bounds.height as i32;

    monitors.iter().any(|m| {
        let work = m.work_area();
        let mx1 = work.position.x;
        let my1 = work.position.y;
        let mx2 = mx1 + work.size.width as i32;
        let my2 = my1 + work.size.height as i32;

        // Require at least 80x80 overlap so titlebar/window is reachable
        let overlap_w = (bx2.min(mx2) - bx1.max(mx1)).max(0);
        let overlap_h = (by2.min(my2) - by1.max(my1)).max(0);
        overlap_w >= 80 && overlap_h >= 80
    })
}

pub fn show_main_window(app: &AppHandle, open_settings: bool) {
    let saved_bounds = app
        .try_state::<Mutex<SettingsStore>>()
        .and_then(|s| s.lock().ok().and_then(|g| g.settings.main_window_bounds));

    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let is_visible = win.is_visible().unwrap_or(false);
        if !is_visible {
            if let Some(bounds) = saved_bounds {
                if bounds.width >= 320
                    && bounds.height >= 400
                    && is_bounds_visible_on_any_monitor(app, bounds)
                {
                    let _ = win.set_size(PhysicalSize::new(bounds.width, bounds.height));
                    let _ = win.set_position(PhysicalPosition::new(bounds.x, bounds.y));
                } else {
                    let _ = win.center();
                }
            }
        }
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        if open_settings {
            let _ = win.emit("open-settings", ());
        }
    }
}

pub fn update_main_window_bounds_in_memory(app: &AppHandle) {
    let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    if win.is_minimized().unwrap_or(false) || !win.is_visible().unwrap_or(false) {
        return;
    }
    let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) else {
        return;
    };
    if size.width < 300 || size.height < 360 {
        return;
    }

    if let Some(state) = app.try_state::<Mutex<SettingsStore>>() {
        if let Ok(mut store) = state.lock() {
            store.settings.main_window_bounds = Some(WindowBounds {
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
            });
        }
    }
}

pub fn save_main_window_bounds(app: &AppHandle) {
    update_main_window_bounds_in_memory(app);
    if let Some(state) = app.try_state::<Mutex<SettingsStore>>() {
        if let Ok(mut store) = state.lock() {
            let next = store.settings.clone();
            let _ = store.save(next);
        }
    }
}

/// Applies global shortcuts atomically: if new registration fails, rolls back to previous shortcuts.
pub fn apply_global_shortcuts(
    app: &AppHandle,
    quick_str: &str,
    main_str: &str,
    rollback_on_error: bool,
) -> Result<ShortcutRegistrationStatus, String> {
    let quick_trim = quick_str.trim();
    let main_trim = main_str.trim();

    if !quick_trim.is_empty()
        && !main_trim.is_empty()
        && normalize_shortcut(quick_trim) == normalize_shortcut(main_trim)
    {
        return Err("「快速记录」与「打开主留言板」不能使用相同的快捷键".to_string());
    }

    let parsed_quick = if quick_trim.is_empty() {
        None
    } else {
        Some(
            Shortcut::from_str(quick_trim)
                .map_err(|e| format!("无效的快速记录快捷键 ({quick_trim}): {e}"))?,
        )
    };

    let parsed_main = if main_trim.is_empty() {
        None
    } else {
        Some(
            Shortcut::from_str(main_trim)
                .map_err(|e| format!("无效的主留言板快捷键 ({main_trim}): {e}"))?,
        )
    };

    let state_mutex = app.state::<Mutex<ShortcutManagerState>>();
    let mut state = state_mutex
        .lock()
        .map_err(|_| "快捷键状态锁异常".to_string())?;

    let prev_quick = state.quick_capture;
    let prev_main = state.open_main;

    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let mut quick_err: Option<String> = None;
    let mut main_err: Option<String> = None;
    let mut reg_quick: Option<Shortcut> = None;
    let mut reg_main: Option<Shortcut> = None;

    if let Some(sc) = parsed_quick {
        match gs.register(sc) {
            Ok(()) => reg_quick = Some(sc),
            Err(e) => {
                quick_err = Some(format!(
                    "快捷键 {quick_trim} 注册失败（可能已被其他程序占用）: {e}"
                ));
            }
        }
    }

    if let Some(sc) = parsed_main {
        match gs.register(sc) {
            Ok(()) => reg_main = Some(sc),
            Err(e) => {
                main_err = Some(format!(
                    "快捷键 {main_trim} 注册失败（可能已被其他程序占用）: {e}"
                ));
            }
        }
    }

    if rollback_on_error && (quick_err.is_some() || main_err.is_some()) {
        let _ = gs.unregister_all();
        if let Some(sc) = prev_quick {
            let _ = gs.register(sc);
        }
        if let Some(sc) = prev_main {
            let _ = gs.register(sc);
        }
        let msg = quick_err.or(main_err).unwrap_or_else(|| "快捷键注册失败".to_string());
        return Err(msg);
    }

    state.quick_capture = reg_quick;
    state.open_main = reg_main;
    state.status = ShortcutRegistrationStatus {
        quick_capture_shortcut: quick_trim.to_string(),
        open_main_shortcut: main_trim.to_string(),
        quick_capture_error: quick_err,
        open_main_error: main_err,
    };

    Ok(state.status.clone())
}

pub fn handle_shortcut_event(app: &AppHandle, shortcut: &Shortcut, event_state: ShortcutState) {
    if event_state != ShortcutState::Pressed {
        return;
    }

    let (is_quick, is_main) = app
        .try_state::<Mutex<ShortcutManagerState>>()
        .and_then(|s| {
            s.lock().ok().map(|g| {
                (
                    g.quick_capture.map(|sc| sc == *shortcut).unwrap_or(false),
                    g.open_main.map(|sc| sc == *shortcut).unwrap_or(false),
                )
            })
        })
        .unwrap_or((false, false));

    if is_quick {
        show_quick_capture(app);
    } else if is_main {
        show_main_window(app, false);
    }
}
