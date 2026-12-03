mod messages;
mod settings;
mod storage;
mod windows;

use messages::{ImportResult, Message, MessageStatus, MessageStore};
use serde::Serialize;
use settings::{AppSettings, SettingsStore};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::GlobalShortcutExt;
use tauri_plugin_opener::OpenerExt;
use windows::{
    apply_global_shortcuts, handle_shortcut_event, hide_quick_capture,
    resize_quick_capture_height, save_main_window_bounds, show_main_window, show_quick_capture,
    update_main_window_bounds_in_memory, ShortcutManagerState, ShortcutRegistrationStatus,
    MAIN_WINDOW_LABEL, QUICK_CAPTURE_WINDOW_LABEL,
};

#[derive(Clone, Serialize)]
struct MessagesUpdatedPayload {
    revision: u64,
}

fn emit_messages_updated(app: &AppHandle, revision: u64) {
    let _ = app.emit("messages-updated", MessagesUpdatedPayload { revision });
}

fn emit_settings_updated(app: &AppHandle, settings: &AppSettings) {
    let _ = app.emit("settings-updated", settings);
}

#[tauri::command]
fn list_messages(store: State<'_, Mutex<MessageStore>>) -> Result<Vec<Message>, String> {
    let guard = store.lock().map_err(|_| "留言存储锁异常".to_string())?;
    Ok(guard.list_active())
}

#[tauri::command]
fn create_message(
    app: AppHandle,
    store: State<'_, Mutex<MessageStore>>,
    content: String,
) -> Result<Message, String> {
    let (msg, rev) = {
        let mut guard = store.lock().map_err(|_| "留言存储锁异常".to_string())?;
        let msg = guard.create(content)?;
        (msg, guard.revision)
    };
    emit_messages_updated(&app, rev);
    Ok(msg)
}

#[tauri::command]
fn update_message(
    app: AppHandle,
    store: State<'_, Mutex<MessageStore>>,
    id: String,
    content: String,
) -> Result<Message, String> {
    let (msg, rev) = {
        let mut guard = store.lock().map_err(|_| "留言存储锁异常".to_string())?;
        let msg = guard.update(&id, content)?;
        (msg, guard.revision)
    };
    emit_messages_updated(&app, rev);
    Ok(msg)
}

#[tauri::command]
fn delete_message(
    app: AppHandle,
    store: State<'_, Mutex<MessageStore>>,
    id: String,
) -> Result<Message, String> {
    let (msg, rev) = {
        let mut guard = store.lock().map_err(|_| "留言存储锁异常".to_string())?;
        let msg = guard.soft_delete(&id)?;
        (msg, guard.revision)
    };
    emit_messages_updated(&app, rev);
    Ok(msg)
}

#[tauri::command]
fn restore_deleted_message(
    app: AppHandle,
    store: State<'_, Mutex<MessageStore>>,
    id: String,
) -> Result<Message, String> {
    let (msg, rev) = {
        let mut guard = store.lock().map_err(|_| "留言存储锁异常".to_string())?;
        let msg = guard.restore_deleted(&id)?;
        (msg, guard.revision)
    };
    emit_messages_updated(&app, rev);
    Ok(msg)
}

#[tauri::command]
fn purge_deleted_message(store: State<'_, Mutex<MessageStore>>, id: String) -> Result<(), String> {
    let mut guard = store.lock().map_err(|_| "留言存储锁异常".to_string())?;
    guard.purge_deleted(&id)
}

#[tauri::command]
fn update_messages_status(
    app: AppHandle,
    store: State<'_, Mutex<MessageStore>>,
    ids: Vec<String>,
    status: MessageStatus,
) -> Result<usize, String> {
    let (changed, rev) = {
        let mut guard = store.lock().map_err(|_| "留言存储锁异常".to_string())?;
        let changed = guard.set_status(&ids, status)?;
        (changed, guard.revision)
    };
    if changed > 0 {
        emit_messages_updated(&app, rev);
    }
    Ok(changed)
}

#[tauri::command]
fn export_messages(
    store: State<'_, Mutex<MessageStore>>,
    path: String,
) -> Result<usize, String> {
    let guard = store.lock().map_err(|_| "留言存储锁异常".to_string())?;
    guard.export_to(&PathBuf::from(path))
}

#[tauri::command]
fn import_messages(
    app: AppHandle,
    store: State<'_, Mutex<MessageStore>>,
    path: String,
) -> Result<ImportResult, String> {
    let (res, rev) = {
        let mut guard = store.lock().map_err(|_| "留言存储锁异常".to_string())?;
        let res = guard.import_from(&PathBuf::from(path))?;
        (res, guard.revision)
    };
    if res.imported > 0 {
        emit_messages_updated(&app, rev);
    }
    Ok(res)
}

#[tauri::command]
fn get_settings(store: State<'_, Mutex<SettingsStore>>) -> Result<AppSettings, String> {
    let guard = store.lock().map_err(|_| "设置存储锁异常".to_string())?;
    Ok(guard.settings.clone())
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    store: State<'_, Mutex<SettingsStore>>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let prev = {
        let guard = store.lock().map_err(|_| "设置存储锁异常".to_string())?;
        guard.settings.clone()
    };

    // Preserve saved window bounds when frontend sends updated settings
    let mut next = settings;
    if next.main_window_bounds.is_none() {
        next.main_window_bounds = prev.main_window_bounds;
    }

    // 1. Apply global shortcuts if changed (with rollback on error)
    if next.quick_capture_shortcut != prev.quick_capture_shortcut
        || next.open_main_shortcut != prev.open_main_shortcut
    {
        apply_global_shortcuts(
            &app,
            &next.quick_capture_shortcut,
            &next.open_main_shortcut,
            true,
        )?;
    }

    // 2. Apply autostart if changed
    if next.launch_at_startup != prev.launch_at_startup {
        let autostart = app.autolaunch();
        if next.launch_at_startup {
            autostart
                .enable()
                .map_err(|e| format!("启用开机自启动失败: {e}"))?;
        } else {
            autostart
                .disable()
                .map_err(|e| format!("关闭开机自启动失败: {e}"))?;
        }
    }

    // 3. Apply always-on-top to quick capture window
    if next.quick_capture_always_on_top != prev.quick_capture_always_on_top {
        if let Some(win) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
            let _ = win.set_always_on_top(next.quick_capture_always_on_top);
        }
    }

    // 4. Persist settings
    let saved = {
        let mut guard = store.lock().map_err(|_| "设置存储锁异常".to_string())?;
        guard.save(next)?
    };

    emit_settings_updated(&app, &saved);
    Ok(saved)
}

#[tauri::command]
fn get_shortcut_status(
    state: State<'_, Mutex<ShortcutManagerState>>,
) -> Result<ShortcutRegistrationStatus, String> {
    let guard = state.lock().map_err(|_| "快捷键状态锁异常".to_string())?;
    Ok(guard.status.clone())
}

#[tauri::command]
fn get_data_dir(app: AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("获取应用数据目录失败: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn open_data_dir(app: AppHandle) -> Result<(), String> {
    let dir = get_data_dir(app.clone())?;
    app.opener()
        .open_path(dir, None::<&str>)
        .map_err(|e| format!("打开数据目录失败: {e}"))
}

#[tauri::command]
fn get_draft(store: State<'_, Mutex<SettingsStore>>) -> Result<String, String> {
    let guard = store.lock().map_err(|_| "设置存储锁异常".to_string())?;
    Ok(guard.get_draft())
}

#[tauri::command]
fn save_draft(store: State<'_, Mutex<SettingsStore>>, content: String) -> Result<(), String> {
    let guard = store.lock().map_err(|_| "设置存储锁异常".to_string())?;
    guard.save_draft(&content)
}

#[tauri::command]
fn hide_quick_capture_window(app: AppHandle) {
    hide_quick_capture(&app);
}

#[tauri::command]
fn show_quick_capture_window(app: AppHandle) {
    show_quick_capture(&app);
}

#[tauri::command]
fn show_main_window_cmd(app: AppHandle, open_settings: Option<bool>) {
    show_main_window(&app, open_settings.unwrap_or(false));
}

#[tauri::command]
fn resize_quick_capture(app: AppHandle, height: f64) {
    resize_quick_capture_height(&app, height);
}

fn setup_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let open_main = MenuItem::with_id(app, "open_main", "打开留言板", true, None::<&str>)?;
    let quick_cap = MenuItem::with_id(app, "quick_capture", "快速记录", true, None::<&str>)?;
    let open_settings = MenuItem::with_id(app, "open_settings", "设置", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "退出应用", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&open_main, &quick_cap, &open_settings, &sep, &quit])?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .tooltip("Thought Inbox")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open_main" => show_main_window(app, false),
            "quick_capture" => show_quick_capture(app),
            "open_settings" => show_main_window(app, true),
            "quit" => {
                save_main_window_bounds(app);
                let _ = app.global_shortcut().unregister_all();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle(), false);
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app, false);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    handle_shortcut_event(app, shortcut, event.state());
                })
                .build(),
        )
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let backup_dir = data_dir.join("backup");

            let message_store =
                MessageStore::load(data_dir.join("messages.json"), backup_dir.clone());
            let mut settings_store = SettingsStore::load(
                data_dir.join("settings.json"),
                backup_dir,
                data_dir.join("draft.txt"),
            );

            // Sync autostart toggle with OS actual state if available
            if let Ok(is_enabled) = app.autolaunch().is_enabled() {
                settings_store.settings.launch_at_startup = is_enabled;
            }

            let initial_settings = settings_store.settings.clone();

            app.manage(Mutex::new(message_store));
            app.manage(Mutex::new(settings_store));
            app.manage(Mutex::new(ShortcutManagerState::default()));

            // Apply initial always-on-top for quick-capture
            if let Some(qc) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
                let _ = qc.set_always_on_top(initial_settings.quick_capture_always_on_top);
            }

            // Register global shortcuts (do not fail startup if default hotkey is occupied)
            let _ = apply_global_shortcuts(
                app.handle(),
                &initial_settings.quick_capture_shortcut,
                &initial_settings.open_main_shortcut,
                false,
            );

            setup_tray(app.handle())?;

            Ok(())
        })
        .on_window_event(|window, event| match window.label() {
            MAIN_WINDOW_LABEL => match event {
                WindowEvent::CloseRequested { api, .. } => {
                    let app = window.app_handle();
                    save_main_window_bounds(app);
                    let close_to_tray = app
                        .try_state::<Mutex<SettingsStore>>()
                        .and_then(|s| s.lock().ok().map(|g| g.settings.close_to_tray))
                        .unwrap_or(true);

                    if close_to_tray {
                        api.prevent_close();
                        let _ = window.hide();
                    } else {
                        let _ = app.global_shortcut().unregister_all();
                        app.exit(0);
                    }
                }
                WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                    update_main_window_bounds_in_memory(window.app_handle());
                }
                WindowEvent::Focused(false) => {
                    save_main_window_bounds(window.app_handle());
                }
                _ => {}
            },
            QUICK_CAPTURE_WINDOW_LABEL => {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            list_messages,
            create_message,
            update_message,
            delete_message,
            restore_deleted_message,
            purge_deleted_message,
            update_messages_status,
            export_messages,
            import_messages,
            get_settings,
            update_settings,
            get_shortcut_status,
            get_data_dir,
            open_data_dir,
            get_draft,
            save_draft,
            hide_quick_capture_window,
            show_quick_capture_window,
            show_main_window_cmd,
            resize_quick_capture,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Thought Inbox");
}
