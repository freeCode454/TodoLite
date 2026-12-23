#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, Position, RunEvent, State, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const WINDOW_W: f64 = 336.0;
const WINDOW_H: f64 = 456.0;
const EDGE_MARGIN: f64 = 20.0;
/// Collapsed capsule (top-right corner of the screen).
const CAPSULE_W: f64 = 176.0;
const CAPSULE_H: f64 = 48.0;
const CAPSULE_MARGIN: f64 = 16.0;
/// Opacity range accepted from the slider (45% .. 100%).
const MIN_OPACITY: f64 = 0.45;
const DEFAULT_OPACITY: f64 = 1.0;
/// Global shortcut that summons / hides the card. Shown in the tray tooltip,
/// the close button tooltip and the README.
const HOTKEY: &str = "Ctrl+Alt+Space";

/// Set once the window has been positioned for the first time in this run, so
/// a shortcut or tray click arriving before `RunEvent::Ready` still gets the
/// restored position.
static FIRST_SHOW_DONE: AtomicBool = AtomicBool::new(false);

/// Whether the global shortcut was actually claimed (it can fail when another
/// app already owns the same key combination). Exposed to the UI via
/// `runtime_info` so the tooltip doesn't promise a hotkey that isn't working.
static HOTKEY_REGISTERED: AtomicBool = AtomicBool::new(false);

/// Debounces the tray icon's left-button-up events so a double-click counts as
/// one toggle instead of flickering visible → hidden → visible.
static LAST_TRAY_CLICK_MS: AtomicU64 = AtomicU64::new(0);

/// True while the window is the small always-on-top capsule in the top-right
/// corner. False while it is the full card that lives at the bottom of the
/// window stack (desktop level).
static COLLAPSED: AtomicBool = AtomicBool::new(false);

/// Serializes writes to todos.json (two rapid clicks can otherwise overlap).
#[derive(Default)]
struct SaveLock(Mutex<()>);

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Todo {
    id: String,
    text: String,
    #[serde(default)]
    done: bool,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    created_at: u64,
    /// `Some("daily")` for a task that replays every day; `None` for a one-off.
    #[serde(default)]
    repeat: Option<String>,
    /// Local day key ("YYYY-MM-DD") on which a daily task was last completed.
    #[serde(default)]
    done_on: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug)]
struct SavedWindowState {
    x: i32,
    y: i32,
    /// The (x, y) above is the expanded card's resting position, even while
    /// collapsed. On startup a collapsed state opens the capsule instead.
    #[serde(default)]
    collapsed: bool,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug)]
struct Settings {
    #[serde(default = "default_opacity")]
    opacity: f64,
}

fn default_opacity() -> f64 {
    DEFAULT_OPACITY
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            opacity: DEFAULT_OPACITY,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UiState {
    collapsed: bool,
    opacity: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadResult {
    todos: Vec<Todo>,
    /// Shown to the user, e.g. when a damaged file was backed up and the list
    /// starts empty. `None` for a normal load.
    warning: Option<String>,
}

#[derive(Serialize)]
struct RuntimeInfo {
    /// `Some("Ctrl+Alt+Space")` when the shortcut is active, otherwise `None`.
    hotkey: Option<String>,
}

/* ---------- paths ---------- */

/// `TODOLITE_DATA_DIR` lets tests (and a portable copy) keep data elsewhere.
fn data_dir(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(dir) = std::env::var("TODOLITE_DATA_DIR") {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }
    app.path().app_data_dir().ok()
}

fn store_path(app: &AppHandle) -> Option<PathBuf> {
    data_dir(app).map(|dir| dir.join("todos.json"))
}

fn window_state_path(app: &AppHandle) -> Option<PathBuf> {
    data_dir(app).map(|dir| dir.join("window.json"))
}

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    data_dir(app).map(|dir| dir.join("settings.json"))
}

/* ---------- small file helpers ---------- */

fn atomic_write(path: &Path, content: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("data.json");
    let tmp = path.with_file_name(format!(".{}.tmp", name));
    fs::write(&tmp, content)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

fn unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/* ---------- todos ---------- */

#[tauri::command]
fn load_todos(app: AppHandle) -> Result<LoadResult, String> {
    let Some(path) = store_path(&app) else {
        return Err("无法定位应用数据目录".to_string());
    };
    let raw = match fs::read_to_string(&path) {
        Ok(raw) => raw,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            // First run (or all items deleted): nothing to read, nothing to warn about.
            return Ok(LoadResult {
                todos: vec![],
                warning: None,
            });
        }
        Err(err) => {
            // Do NOT pretend the list is empty: the UI pauses saving on this
            // error so an unreadable file is never overwritten.
            return Err(format!("读取待办失败，已暂停保存以免覆盖原数据：{err}"));
        }
    };
    match serde_json::from_str::<Vec<Todo>>(&raw) {
        Ok(todos) => Ok(LoadResult {
            todos,
            warning: None,
        }),
        Err(err) => {
            // Never silently throw a damaged file away: keep a copy next to it.
            eprintln!("[todolite] todos.json parse failed: {err}");
            let backup = path.with_file_name(format!("todos.corrupt-{}.json", unix_secs()));
            match fs::copy(&path, &backup) {
                Ok(_) => {
                    let backup_name = backup
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("todos.corrupt.json");
                    Ok(LoadResult {
                        todos: vec![],
                        warning: Some(format!(
                            "待办数据无法解析，已备份为 {backup_name}，当前从空列表开始"
                        )),
                    })
                }
                Err(copy_err) => {
                    // Without a backup, saving would destroy the only copy.
                    Err(format!(
                        "待办数据无法解析且备份失败（{copy_err}），已暂停保存以免覆盖原文件"
                    ))
                }
            }
        }
    }
}

#[tauri::command]
fn runtime_info() -> RuntimeInfo {
    RuntimeInfo {
        hotkey: if HOTKEY_REGISTERED.load(Ordering::SeqCst) {
            Some(HOTKEY.to_string())
        } else {
            None
        },
    }
}

fn load_settings(app: &AppHandle) -> Settings {
    let mut settings = settings_path(app)
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str::<Settings>(&raw).ok())
        .unwrap_or_default();
    if !settings.opacity.is_finite() {
        settings.opacity = DEFAULT_OPACITY;
    }
    settings.opacity = settings.opacity.clamp(MIN_OPACITY, 1.0);
    settings
}

/// Initial UI state for the frontend: capsule or card, plus saved opacity.
#[tauri::command]
fn get_ui_state(app: AppHandle) -> UiState {
    UiState {
        collapsed: COLLAPSED.load(Ordering::SeqCst),
        opacity: load_settings(&app).opacity,
    }
}

/// Persist the opacity slider value (clamped to the supported range).
#[tauri::command]
fn set_opacity(app: AppHandle, opacity: f64) -> Result<(), String> {
    if !opacity.is_finite() {
        return Err("无效的透明度数值".to_string());
    }
    let settings = Settings {
        opacity: opacity.clamp(MIN_OPACITY, 1.0),
    };
    let path = settings_path(&app).ok_or_else(|| "无法定位应用数据目录".to_string())?;
    let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    atomic_write(&path, &json).map_err(|e| format!("保存透明度失败：{e}"))
}

#[tauri::command]
fn save_todos(app: AppHandle, todos: Vec<Todo>, lock: State<'_, SaveLock>) -> Result<(), String> {
    let _guard = lock.0.lock().map_err(|_| "save lock poisoned".to_string())?;
    let path = store_path(&app).ok_or_else(|| "无法定位应用数据目录".to_string())?;
    let json = serde_json::to_string_pretty(&todos).map_err(|e| e.to_string())?;
    // 原子写：先写临时文件再替换，避免写一半断电导致数据损坏
    atomic_write(&path, &json).map_err(|e| e.to_string())
}

fn export_dir(app: &AppHandle) -> PathBuf {
    if let Ok(dir) = std::env::var("TODOLITE_EXPORT_DIR") {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let paths = app.path();
    if let Ok(dir) = paths.download_dir() {
        if dir.is_dir() {
            return dir;
        }
    }
    for candidate in [paths.desktop_dir(), paths.document_dir()] {
        if let Ok(dir) = candidate {
            if dir.is_dir() {
                return dir;
            }
        }
    }
    data_dir(app).unwrap_or_else(|| PathBuf::from("."))
}

/// Writes a JSON backup of the current list and returns the full path of the
/// new file. The file lives in the user's Downloads folder (or the first
/// existing fallback) and never overwrites an earlier backup.
#[tauri::command]
fn export_todos(app: AppHandle, todos: Vec<Todo>, stamp: String) -> Result<String, String> {
    let dir = export_dir(&app);
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建导出目录: {e}"))?;
    let stamp: String = stamp
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '-')
        .take(20)
        .collect();
    let stamp = if stamp.is_empty() {
        unix_secs().to_string()
    } else {
        stamp
    };
    let mut path = dir.join(format!("TodoLite-待办备份-{stamp}.json"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("TodoLite-待办备份-{stamp}-{n}.json"));
        n += 1;
    }
    let json = serde_json::to_string_pretty(&todos).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| format!("写入导出文件失败: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Opens Explorer with the exported backup selected.
#[tauri::command]
fn reveal_export(path: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    if !path.is_file() {
        return Err("导出文件不存在".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("explorer.exe");
        cmd.arg(format!("/select,{}", path.display()));
        cmd.spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
    }
    Ok(())
}

/* ---------- window position / capsule state ---------- */

fn saved_window_state(app: &AppHandle) -> Option<SavedWindowState> {
    let path = window_state_path(app)?;
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<SavedWindowState>(&raw).ok()
}

fn save_window_state(app: &AppHandle, state: SavedWindowState) {
    let Some(path) = window_state_path(app) else {
        return;
    };
    let json = format!(
        "{{\n  \"x\": {},\n  \"y\": {},\n  \"collapsed\": {}\n}}\n",
        state.x, state.y, state.collapsed
    );
    if let Err(err) = atomic_write(&path, &json) {
        eprintln!("[todolite] saving window state failed: {err}");
    }
}

fn emit_window_mode(app: &AppHandle, mode: &str) {
    let _ = app.emit("window-mode", mode);
}

/// Dedicated saver thread: after the window stops moving for ~350 ms, write
/// the latest position once (dragging fires `Moved` continuously). Moves while
/// collapsed are ignored: `x/y` always remember the expanded card's spot.
fn start_position_saver(app: &AppHandle, rx: Receiver<PhysicalPosition<i32>>) {
    let app_owner = app.clone();
    std::thread::spawn(move || {
        while let Ok(mut pos) = rx.recv() {
            loop {
                match rx.recv_timeout(Duration::from_millis(350)) {
                    Ok(next) => pos = next,
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            if !COLLAPSED.load(Ordering::SeqCst) {
                save_window_state(
                    &app_owner,
                    SavedWindowState {
                        x: pos.x,
                        y: pos.y,
                        collapsed: false,
                    },
                );
            }
        }
    });
}

fn save_current_position(app: &AppHandle) {
    // Keep the expanded card's saved position untouched while collapsed.
    if COLLAPSED.load(Ordering::SeqCst) {
        return;
    }
    if let Some(win) = app.get_webview_window("main") {
        if let Ok(pos) = win.outer_position() {
            save_window_state(
                app,
                SavedWindowState {
                    x: pos.x,
                    y: pos.y,
                    collapsed: false,
                },
            );
        }
    }
}

/// True when at least ~35% of the card would be visible on some monitor, so a
/// position remembered from an unplugged display is not restored off-screen.
fn position_is_usable(win: &tauri::WebviewWindow, x: i32, y: i32) -> bool {
    let Ok(size) = win.outer_size() else {
        return false;
    };
    let (w, h) = (size.width as i64, size.height as i64);
    if w == 0 || h == 0 {
        return false;
    }
    let Ok(monitors) = win.available_monitors() else {
        return false;
    };
    let win_area = w * h;
    monitors.iter().any(|monitor| {
        let mp = monitor.position();
        let ms = monitor.size();
        let overlap_w = ((x as i64 + w).min(mp.x as i64 + ms.width as i64) - (x as i64).max(mp.x as i64)).max(0);
        let overlap_h = ((y as i64 + h).min(mp.y as i64 + ms.height as i64) - (y as i64).max(mp.y as i64)).max(0);
        overlap_w * overlap_h * 100 >= win_area * 35
    })
}

/// Right edge of the primary monitor, slightly above vertical centre — the
/// original TodoLite resting spot.
fn default_position(win: &tauri::WebviewWindow) -> Option<(i32, i32)> {
    let monitor = win.primary_monitor().ok().flatten()?;
    let scale = monitor.scale_factor();
    let msize = monitor.size();
    let mpos = monitor.position();
    let w = (WINDOW_W * scale).round() as i32;
    let h = (WINDOW_H * scale).round() as i32;
    let margin = (EDGE_MARGIN * scale).round() as i32;
    let x = mpos.x + msize.width as i32 - w - margin;
    let y = mpos.y + (msize.height as i32 - h) / 2 - (msize.height as i32 / 14);
    Some((x, y))
}

fn apply_initial_position(win: &tauri::WebviewWindow, app: &AppHandle) {
    // 隐藏创建时窗口尺寸可能退化为最小值，显示前显式恢复
    let _ = win.set_size(tauri::LogicalSize::new(WINDOW_W, WINDOW_H));
    let saved = saved_window_state(app);
    let target = saved
        .filter(|state| position_is_usable(win, state.x, state.y))
        .map(|state| (state.x, state.y))
        .or_else(|| default_position(win));
    if let Some((x, y)) = target {
        let _ = win.set_position(Position::Physical(PhysicalPosition::new(x, y)));
    }
}

/// One-time setup before the first show: decide card vs capsule and place the
/// card at its remembered position. `COLLAPSED` is also seeded in `setup`, so
/// `get_ui_state` is correct even if the frontend asks before `Ready`.
fn ensure_window_state(win: &tauri::WebviewWindow, app: &AppHandle) {
    if !FIRST_SHOW_DONE.swap(true, Ordering::SeqCst) {
        let saved = saved_window_state(app);
        let collapsed = saved.map(|state| state.collapsed).unwrap_or(false);
        COLLAPSED.store(collapsed, Ordering::SeqCst);
        if !collapsed {
            apply_initial_position(win, app);
        }
    }
}

/// Collapsed layout: topmost pill in the top-right corner of the monitor that
/// holds the card. The expanded position is remembered in window.json.
fn apply_capsule_layout(win: &tauri::WebviewWindow, app: &AppHandle) {
    let saved = saved_window_state(app);
    // Prefer the monitor the card is actually on right now (a drag that ended
    // less than 350 ms ago may not be in window.json yet); when starting
    // collapsed, fall back to the monitor of the remembered card position.
    let live_probe = if win.is_visible().unwrap_or(false) {
        win.outer_position()
            .ok()
            .map(|pos| (pos.x + 10, pos.y + 10))
    } else {
        None
    };
    let saved_probe = saved.map(|state| (state.x + 10, state.y + 10));
    let monitor = live_probe
        .or(saved_probe)
        .and_then(|(x, y)| win.monitor_from_point(x as f64, y as f64).ok().flatten())
        .or_else(|| win.current_monitor().ok().flatten())
        .or_else(|| win.primary_monitor().ok().flatten());

    // Order matters: clear "bottom" before setting topmost, otherwise the
    // bottom-off transition (HWND_NOTOPMOST) would cancel topmost again.
    let _ = win.set_always_on_bottom(false);
    let _ = win.set_always_on_top(true);
    let _ = win.set_size(tauri::LogicalSize::new(CAPSULE_W, CAPSULE_H));
    if let Some(monitor) = monitor {
        let scale = monitor.scale_factor();
        let msize = monitor.size();
        let mpos = monitor.position();
        let w = (CAPSULE_W * scale).round() as i32;
        let margin = (CAPSULE_MARGIN * scale).round() as i32;
        let x = mpos.x + msize.width as i32 - w - margin;
        let y = mpos.y + margin;
        let _ = win.set_position(Position::Physical(PhysicalPosition::new(x, y)));
    }
}

/// Make the expanded card float above other windows for the duration of its
/// focus. It returns to the desktop layer when focus is lost (see
/// `WindowEvent::Focused(false)`).
fn bring_to_front_and_focus(win: &tauri::WebviewWindow) {
    let _ = win.set_always_on_top(false);
    let _ = win.set_always_on_bottom(false);
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_focus();
}

/// Show the window without activating it, so launching the app doesn't pull
/// focus away from whatever the user is doing. Tauri's own `show()` uses
/// SW_SHOW (which activates), so the first show goes through Win32 directly
/// with SW_SHOWNOACTIVATE. Later summons still use `bring_to_front_and_focus`.
fn show_without_focus(win: &tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
            return;
        }
    }
    let _ = win.show();
}

fn show_initial(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    ensure_window_state(&win, app);
    if COLLAPSED.load(Ordering::SeqCst) {
        apply_capsule_layout(&win, app);
        show_without_focus(&win);
    } else {
        let _ = win.set_always_on_top(false);
        let _ = win.set_always_on_bottom(true);
        show_without_focus(&win);
        // Showing must not lift the card above other windows.
        let _ = win.set_always_on_bottom(true);
    }
}

fn show_capsule(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    apply_capsule_layout(&win, app);
    let _ = win.show();
    let _ = win.set_focus();
}

fn raise_and_focus(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    ensure_window_state(&win, app);
    if COLLAPSED.load(Ordering::SeqCst) {
        let _ = expand_window_inner(app);
        return;
    }
    bring_to_front_and_focus(&win);
}

fn collapse_window_inner(app: &AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "主窗口不存在".to_string())?;
    ensure_window_state(&win, app);
    if COLLAPSED.load(Ordering::SeqCst) {
        return Ok(());
    }
    // Remember where the card was before moving it to the corner.
    let pos = win.outer_position().map_err(|e| e.to_string())?;
    save_window_state(
        app,
        SavedWindowState {
            x: pos.x,
            y: pos.y,
            collapsed: true,
        },
    );
    COLLAPSED.store(true, Ordering::SeqCst);
    apply_capsule_layout(&win, app);
    let _ = win.show();
    emit_window_mode(app, "collapsed");
    Ok(())
}

fn expand_window_inner(app: &AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "主窗口不存在".to_string())?;
    ensure_window_state(&win, app);
    if !COLLAPSED.swap(false, Ordering::SeqCst) {
        // Already a card: just bring it forward (shortcut / second launch).
        bring_to_front_and_focus(&win);
        return Ok(());
    }
    let _ = win.set_always_on_top(false);
    let _ = win.set_always_on_bottom(false);
    let _ = win.set_size(tauri::LogicalSize::new(WINDOW_W, WINDOW_H));
    let saved = saved_window_state(app);
    let target = saved
        .filter(|state| position_is_usable(&win, state.x, state.y))
        .map(|state| (state.x, state.y))
        .or_else(|| default_position(&win));
    if let Some((x, y)) = target {
        let _ = win.set_position(Position::Physical(PhysicalPosition::new(x, y)));
        save_window_state(
            app,
            SavedWindowState {
                x,
                y,
                collapsed: false,
            },
        );
    }
    bring_to_front_and_focus(&win);
    emit_window_mode(app, "expanded");
    Ok(())
}

#[tauri::command]
fn collapse_window(app: AppHandle) -> Result<(), String> {
    collapse_window_inner(&app)
}

#[tauri::command]
fn expand_window(app: AppHandle) -> Result<(), String> {
    expand_window_inner(&app)
}

/// Global shortcut: a collapsed capsule expands into the card; a visible and
/// focused card hides; otherwise the card is summoned to the front.
fn toggle_from_shortcut(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if COLLAPSED.load(Ordering::SeqCst) {
        let _ = expand_window_inner(app);
        return;
    }
    let visible = win.is_visible().unwrap_or(false);
    let focused = win.is_focused().unwrap_or(false);
    if visible && focused {
        let _ = win.hide();
    } else {
        raise_and_focus(app);
    }
}

/// Tray icon click / menu entry: plain toggle based on visibility.
fn toggle_from_tray(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if win.is_visible().unwrap_or(false) {
        let _ = win.hide();
    } else if COLLAPSED.load(Ordering::SeqCst) {
        show_capsule(app);
    } else {
        raise_and_focus(app);
    }
}

/* ---------- tray icon ---------- */

fn tray_left_click(app: &AppHandle) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let last = LAST_TRAY_CLICK_MS.load(Ordering::SeqCst);
    // Guard against the wall clock moving backwards: only debounce when `now`
    // is actually after the previous click, so a clock adjustment can never
    // make the tray icon unresponsive.
    if now >= last && now - last < 350 {
        return;
    }
    LAST_TRAY_CLICK_MS.store(now, Ordering::SeqCst);
    toggle_from_tray(app);
}

fn setup_tray(app: &tauri::App, hotkey_ok: bool) -> tauri::Result<()> {
    let toggle_label = if hotkey_ok {
        format!("显示 / 隐藏（{HOTKEY}）")
    } else {
        "显示 / 隐藏".to_string()
    };
    let tooltip = if hotkey_ok {
        format!("TodoLite · 今日待办（{HOTKEY} 呼出）")
    } else {
        "TodoLite · 今日待办".to_string()
    };
    let toggle_item = MenuItem::with_id(
        app,
        "toggle",
        toggle_label,
        true,
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, "quit", "退出 TodoLite", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&toggle_item, &separator, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("todolite-tray")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip(tooltip);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" => toggle_from_tray(app),
            "quit" => {
                save_current_position(app);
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
                tray_left_click(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

/* ---------- entry point ---------- */

fn main() {
    let app = tauri::Builder::default()
        // Must be registered first: a second launch wakes this instance instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            raise_and_focus(app);
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(SaveLock::default())
        .invoke_handler(tauri::generate_handler![
            load_todos,
            save_todos,
            export_todos,
            reveal_export,
            runtime_info,
            get_ui_state,
            set_opacity,
            collapse_window,
            expand_window
        ])
        .setup(|app| {
            // Seed the mode before the frontend loads, so `get_ui_state` never
            // reports "card" while a collapsed session is starting up.
            let start_collapsed = saved_window_state(app.handle())
                .map(|state| state.collapsed)
                .unwrap_or(false);
            COLLAPSED.store(start_collapsed, Ordering::SeqCst);

            let hotkey_ok = match app.global_shortcut().on_shortcut(HOTKEY, |app, _, event| {
                if event.state() == ShortcutState::Pressed {
                    toggle_from_shortcut(app);
                }
            }) {
                Ok(()) => {
                    HOTKEY_REGISTERED.store(true, Ordering::SeqCst);
                    true
                }
                Err(err) => {
                    eprintln!("[todolite] could not register global shortcut {HOTKEY}: {err}");
                    false
                }
            };
            eprintln!("[todolite] global shortcut {HOTKEY} registered={hotkey_ok}");

            setup_tray(app, hotkey_ok)?;

            let win = app
                .get_webview_window("main")
                .expect("main window is defined in tauri.conf.json");
            let (tx, rx): (Sender<PhysicalPosition<i32>>, Receiver<PhysicalPosition<i32>>) =
                mpsc::channel();
            start_position_saver(app.handle(), rx);

            let win_for_event = win.clone();
            win.on_window_event(move |event| match event {
                WindowEvent::CloseRequested { api, .. } => {
                    // Closing only hides: the app stays alive in the tray and
                    // keeps its data. Use the tray menu's 退出 to really quit.
                    api.prevent_close();
                    let _ = win_for_event.hide();
                }
                WindowEvent::Moved(pos) => {
                    let _ = tx.send(*pos);
                }
                WindowEvent::Focused(false) => {
                    // The card only floats while it is being used; once focus
                    // leaves, it drops back below every other window.
                    if !COLLAPSED.load(Ordering::SeqCst) {
                        let _ = win_for_event.set_always_on_bottom(true);
                    }
                }
                _ => {}
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building TodoLite");

    app.run(|app_handle, event| match event {
        RunEvent::Ready => show_initial(app_handle),
        RunEvent::ExitRequested { .. } | RunEvent::Exit => save_current_position(app_handle),
        _ => {}
    });
}
