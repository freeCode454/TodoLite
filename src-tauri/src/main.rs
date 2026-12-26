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
use tauri_plugin_autostart::ManagerExt as AutoStartManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const WINDOW_W: f64 = 336.0;
const WINDOW_H: f64 = 456.0;
const MIN_WINDOW_W: f64 = 280.0;
const MAX_WINDOW_W: f64 = 560.0;
const MIN_WINDOW_H: f64 = 360.0;
const MAX_WINDOW_H: f64 = 760.0;
const EDGE_MARGIN: f64 = 20.0;
/// Collapsed capsule size. It always sits at the top-right corner of the
/// card's own window rectangle (not at the screen corner).
const CAPSULE_W: f64 = 112.0;
const CAPSULE_H: f64 = 48.0;
/// How long the CSS morph takes before the collapsed window snaps to the
/// capsule rectangle (kept slightly longer than the CSS transition).
const MORPH_SNAP_MS: u64 = 340;
/// Opacity range accepted from the slider (45% .. 100%).
const MIN_OPACITY: f64 = 0.45;
const DEFAULT_OPACITY: f64 = 1.0;
/// Font size range accepted from the settings panel (px).
const MIN_FONT_SIZE: f64 = 10.5;
const MAX_FONT_SIZE: f64 = 16.0;
const DEFAULT_FONT_SIZE: f64 = 12.5;
/// Card / capsule corner radius range accepted from the settings panel (px).
const MIN_RADIUS: f64 = 0.0;
const MAX_RADIUS: f64 = 24.0;
const DEFAULT_CARD_RADIUS: f64 = 0.0;
const DEFAULT_CAPSULE_RADIUS: f64 = 0.0;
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

/// True while the window is the small capsule anchored at the top-right of
/// the card rectangle. Both the card and the capsule always stay at the
/// bottom of the window stack.
static COLLAPSED: AtomicBool = AtomicBool::new(false);

/// Bumped whenever the collapsed/expanded state changes, so a pending
/// "snap to capsule" timer from an interrupted collapse can be ignored.
static MODE_GENERATION: AtomicU64 = AtomicU64::new(0);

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
    /// Optional custom category tag (e.g. "学习"), stored on the todo itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tag: Option<String>,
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

#[derive(Serialize, Deserialize, Clone, Debug)]
struct Settings {
    #[serde(default = "default_opacity")]
    opacity: f64,
    /// May be turned off from the appearance panel. Missing = enabled.
    #[serde(default = "default_autostart")]
    autostart: bool,
    #[serde(default = "default_font_family")]
    font_family: String,
    #[serde(default = "default_font_size")]
    font_size: f64,
    #[serde(default = "default_window_width")]
    window_width: f64,
    #[serde(default = "default_window_height")]
    window_height: f64,
    /// `border_radius` is the legacy single-radius key; it now maps to the card.
    #[serde(default = "default_card_radius", alias = "border_radius")]
    card_radius: f64,
    #[serde(default = "default_capsule_radius")]
    capsule_radius: f64,
    /// Custom category tags shown on the card's left border.
    #[serde(default = "default_tags")]
    tags: Vec<String>,
}

fn default_opacity() -> f64 {
    DEFAULT_OPACITY
}

fn default_autostart() -> bool {
    true
}

fn default_font_family() -> String {
    "system".to_string()
}

fn default_font_size() -> f64 {
    DEFAULT_FONT_SIZE
}

fn default_window_width() -> f64 {
    WINDOW_W
}

fn default_window_height() -> f64 {
    WINDOW_H
}

fn default_card_radius() -> f64 {
    DEFAULT_CARD_RADIUS
}

fn default_capsule_radius() -> f64 {
    DEFAULT_CAPSULE_RADIUS
}

fn default_tags() -> Vec<String> {
    vec!["学习".to_string(), "日常".to_string()]
}

const MAX_TAGS: usize = 12;
const MAX_TAG_CHARS: usize = 8;

fn normalize_tags(raw: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for item in raw {
        let trimmed: String = item.trim().chars().take(MAX_TAG_CHARS).collect();
        if trimmed.is_empty() || out.iter().any(|existing| existing == &trimmed) {
            continue;
        }
        out.push(trimmed);
        if out.len() >= MAX_TAGS {
            break;
        }
    }
    out
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            opacity: DEFAULT_OPACITY,
            autostart: true,
            font_family: default_font_family(),
            font_size: DEFAULT_FONT_SIZE,
            window_width: WINDOW_W,
            window_height: WINDOW_H,
            card_radius: DEFAULT_CARD_RADIUS,
            capsule_radius: DEFAULT_CAPSULE_RADIUS,
            tags: default_tags(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UiState {
    collapsed: bool,
    opacity: f64,
    /// False when settings.json is missing/unreadable, so the frontend can
    /// restore the opacity from its localStorage mirror and write it back.
    opacity_saved: bool,
    autostart: bool,
    font_family: String,
    font_size: f64,
    window_width: f64,
    window_height: f64,
    card_radius: f64,
    capsule_radius: f64,
    tags: Vec<String>,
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
    if !matches!(settings.font_family.as_str(), "yahei" | "song" | "mono") {
        settings.font_family = default_font_family();
    }
    if !settings.font_size.is_finite() {
        settings.font_size = DEFAULT_FONT_SIZE;
    }
    settings.font_size = settings.font_size.clamp(MIN_FONT_SIZE, MAX_FONT_SIZE);
    if !settings.window_width.is_finite() {
        settings.window_width = WINDOW_W;
    }
    if !settings.window_height.is_finite() {
        settings.window_height = WINDOW_H;
    }
    settings.window_width = settings.window_width.clamp(MIN_WINDOW_W, MAX_WINDOW_W);
    settings.window_height = settings.window_height.clamp(MIN_WINDOW_H, MAX_WINDOW_H);
    if !settings.card_radius.is_finite() {
        settings.card_radius = DEFAULT_CARD_RADIUS;
    }
    settings.card_radius = settings.card_radius.clamp(MIN_RADIUS, MAX_RADIUS);
    if !settings.capsule_radius.is_finite() {
        settings.capsule_radius = DEFAULT_CAPSULE_RADIUS;
    }
    settings.capsule_radius = settings.capsule_radius.clamp(MIN_RADIUS, MAX_RADIUS);
    settings.tags = normalize_tags(settings.tags);
    settings
}

fn window_size(app: &AppHandle) -> (f64, f64) {
    let settings = load_settings(app);
    (settings.window_width, settings.window_height)
}

fn settings_were_saved(app: &AppHandle) -> bool {
    settings_path(app)
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str::<Settings>(&raw).ok())
        .is_some()
}

/// `TODOLITE_DATA_DIR` is only used by tests / a portable copy; in that mode
/// we never touch the Windows autostart registry.
fn is_test_mode() -> bool {
    std::env::var("TODOLITE_DATA_DIR")
        .map(|value| !value.trim().is_empty())
        .unwrap_or(false)
}

fn save_settings(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let path = settings_path(app).ok_or_else(|| "无法定位应用数据目录".to_string())?;
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    atomic_write(&path, &json).map_err(|e| format!("保存设置失败：{e}"))
}

/// Initial UI state for the frontend: capsule or card, saved opacity and the
/// real autostart status.
#[tauri::command]
fn get_ui_state(app: AppHandle) -> UiState {
    let settings = load_settings(&app);
    let autostart = if is_test_mode() {
        settings.autostart
    } else {
        app.autolaunch()
            .is_enabled()
            .unwrap_or(settings.autostart)
    };
    UiState {
        collapsed: COLLAPSED.load(Ordering::SeqCst),
        opacity: settings.opacity,
        opacity_saved: settings_were_saved(&app),
        autostart,
        font_family: settings.font_family,
        font_size: settings.font_size,
        window_width: settings.window_width,
        window_height: settings.window_height,
        card_radius: settings.card_radius,
        capsule_radius: settings.capsule_radius,
        tags: settings.tags,
    }
}

/// Persist the opacity slider value (clamped to the supported range), keeping
/// the other settings (autostart) intact.
#[tauri::command]
fn set_opacity(app: AppHandle, opacity: f64) -> Result<(), String> {
    if !opacity.is_finite() {
        return Err("无效的透明度数值".to_string());
    }
    let mut settings = load_settings(&app);
    settings.opacity = opacity.clamp(MIN_OPACITY, 1.0);
    save_settings(&app, &settings)
}

/// Persist the font family and size chosen in the settings panel.
#[tauri::command]
fn set_typography(app: AppHandle, family: String, size: f64) -> Result<(), String> {
    if !size.is_finite() {
        return Err("无效的字号数值".to_string());
    }
    let mut settings = load_settings(&app);
    settings.font_family = match family.as_str() {
        "yahei" | "song" | "mono" => family,
        _ => default_font_family(),
    };
    settings.font_size = size.clamp(MIN_FONT_SIZE, MAX_FONT_SIZE);
    save_settings(&app, &settings)
}

/// Persist the custom category tags chosen in the settings panel.
#[tauri::command]
fn set_tags(app: AppHandle, tags: Vec<String>) -> Result<(), String> {
    let mut settings = load_settings(&app);
    settings.tags = normalize_tags(tags);
    save_settings(&app, &settings)
}

/// Persist the card and capsule corner radii chosen in the settings panel.
#[tauri::command]
fn set_corner_radii(
    app: AppHandle,
    card_radius: f64,
    capsule_radius: f64,
) -> Result<(), String> {
    if !card_radius.is_finite() || !capsule_radius.is_finite() {
        return Err("无效的圆角数值".to_string());
    }
    let mut settings = load_settings(&app);
    settings.card_radius = card_radius.clamp(MIN_RADIUS, MAX_RADIUS);
    settings.capsule_radius = capsule_radius.clamp(MIN_RADIUS, MAX_RADIUS);
    save_settings(&app, &settings)
}

/// Persist the card width/height and resize the window immediately when it is
/// showing as a card (the capsule keeps its own fixed size).
#[tauri::command]
fn set_window_size(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    if !width.is_finite() || !height.is_finite() {
        return Err("无效的窗口尺寸".to_string());
    }
    let mut settings = load_settings(&app);
    settings.window_width = width.clamp(MIN_WINDOW_W, MAX_WINDOW_W);
    settings.window_height = height.clamp(MIN_WINDOW_H, MAX_WINDOW_H);
    save_settings(&app, &settings)?;
    if !COLLAPSED.load(Ordering::SeqCst) {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.set_size(tauri::LogicalSize::new(
                settings.window_width,
                settings.window_height,
            ));
            // Keep the resized card inside its monitor, keeping the usual edge margin.
            if let (Ok(pos), Ok(size), Ok(Some(monitor))) = (
                win.outer_position(),
                win.outer_size(),
                win.current_monitor(),
            ) {
                let mp = monitor.position();
                let ms = monitor.size();
                let margin = (EDGE_MARGIN * monitor.scale_factor()).round() as i32;
                let min_x = mp.x + margin;
                let max_x = (mp.x + ms.width as i32 - size.width as i32 - margin).max(min_x);
                let min_y = mp.y + margin;
                let max_y = (mp.y + ms.height as i32 - size.height as i32 - margin).max(min_y);
                let x = pos.x.clamp(min_x, max_x);
                let y = pos.y.clamp(min_y, max_y);
                if x != pos.x || y != pos.y {
                    let _ = win.set_position(Position::Physical(PhysicalPosition::new(x, y)));
                }
            }
        }
    }
    Ok(())
}

/// Toggle "launch at login" from the appearance panel.
#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    if !is_test_mode() {
        if enabled {
            app.autolaunch()
                .enable()
                .map_err(|e| format!("开启开机自启失败：{e}"))?;
        } else {
            app.autolaunch()
                .disable()
                .map_err(|e| format!("关闭开机自启失败：{e}"))?;
        }
    }
    let mut settings = load_settings(&app);
    settings.autostart = enabled;
    save_settings(&app, &settings)
}

/// Keep the registry entry in sync with the saved preference every launch.
/// Enabling on each launch also refreshes the executable path after an update.
fn reconcile_autostart(app: &tauri::App) {
    if is_test_mode() {
        return;
    }
    let settings = load_settings(app.handle());
    let result = if settings.autostart {
        app.autolaunch().enable()
    } else {
        app.autolaunch().disable()
    };
    if let Err(err) = result {
        eprintln!("[todolite] autostart reconcile failed: {err}");
    }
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

/// Save a physical window position as the expanded card's resting spot.
/// While collapsed, the capsule may be dragged freely, so convert its
/// top-left back to the card rectangle whose top-right corner anchors it.
fn save_position_for_mode(app: &AppHandle, win: &tauri::WebviewWindow, pos: PhysicalPosition<i32>) {
    let collapsed = COLLAPSED.load(Ordering::SeqCst);
    let mut x = pos.x;
    let y = pos.y;
    if collapsed {
        let scale = monitor_scale_at(win, pos.x, pos.y);
        let (card_w, _) = window_size(app);
        let dx = ((card_w - CAPSULE_W) * scale).round() as i32;
        x = pos.x - dx;
    }
    save_window_state(
        app,
        SavedWindowState {
            x,
            y,
            collapsed,
        },
    );
}

/// Dedicated saver thread: after the window stops moving for ~350 ms, write
/// the latest position once (dragging fires `Moved` continuously). Both the
/// card and the collapsed capsule can be dragged.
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
            if let Some(win) = app_owner.get_webview_window("main") {
                save_position_for_mode(&app_owner, &win, pos);
            }
        }
    });
}

fn save_current_position(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        if let Ok(pos) = win.outer_position() {
            save_position_for_mode(app, &win, pos);
        }
    }
}

/// True when at least ~35% of the given physical rectangle would be visible
/// on some monitor, so a position remembered from an unplugged display is not
/// restored off-screen.
fn rect_is_usable(win: &tauri::WebviewWindow, x: i32, y: i32, w: i64, h: i64) -> bool {
    if w <= 0 || h <= 0 {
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

fn position_is_usable(win: &tauri::WebviewWindow, app: &AppHandle, x: i32, y: i32) -> bool {
    let scale = monitor_scale_at(win, x, y);
    let (card_w, card_h) = window_size(app);
    let w = (card_w * scale).round() as i64;
    let h = (card_h * scale).round() as i64;
    rect_is_usable(win, x, y, w, h)
}

fn usable_card_position(win: &tauri::WebviewWindow, app: &AppHandle) -> Option<(i32, i32)> {
    saved_window_state(app)
        .filter(|state| position_is_usable(win, app, state.x, state.y))
        .map(|state| (state.x, state.y))
        .or_else(|| default_position(win, app))
}

/// Right edge of the primary monitor, slightly above vertical centre — the
/// original TodoLite resting spot.
fn default_position(win: &tauri::WebviewWindow, app: &AppHandle) -> Option<(i32, i32)> {
    let monitor = win.primary_monitor().ok().flatten()?;
    let scale = monitor.scale_factor();
    let msize = monitor.size();
    let mpos = monitor.position();
    let (card_w, card_h) = window_size(app);
    let w = (card_w * scale).round() as i32;
    let h = (card_h * scale).round() as i32;
    let margin = (EDGE_MARGIN * scale).round() as i32;
    let x = mpos.x + msize.width as i32 - w - margin;
    let y = mpos.y + (msize.height as i32 - h) / 2 - (msize.height as i32 / 14);
    Some((x, y))
}

fn apply_initial_position(win: &tauri::WebviewWindow, app: &AppHandle) {
    // 隐藏创建时窗口尺寸可能退化为最小值，显示前显式恢复
    let (card_w, card_h) = window_size(app);
    let _ = win.set_size(tauri::LogicalSize::new(card_w, card_h));
    let saved = saved_window_state(app);
    let target = saved
        .filter(|state| position_is_usable(win, app, state.x, state.y))
        .map(|state| (state.x, state.y))
        .or_else(|| default_position(win, app));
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

fn monitor_scale_at(win: &tauri::WebviewWindow, x: i32, y: i32) -> f64 {
    win.monitor_from_point(x as f64 + 10.0, y as f64 + 10.0)
        .ok()
        .flatten()
        .or_else(|| win.current_monitor().ok().flatten())
        .or_else(|| win.primary_monitor().ok().flatten())
        .map(|monitor| monitor.scale_factor())
        .unwrap_or(1.0)
}

/// Top-left of the capsule window when the expanded card's top-left is
/// `(x, y)`: the capsule sits at the card window's top-right corner.
fn capsule_position_from_card(x: i32, y: i32, card_w: f64, scale: f64) -> (i32, i32) {
    let dx = ((card_w - CAPSULE_W) * scale).round() as i32;
    (x + dx, y)
}

/// Every mode lives at the desktop layer: never topmost, never above other
/// windows. Keyboard focus may change, z-order may not.
fn pin_to_desktop(win: &tauri::WebviewWindow) {
    let _ = win.set_always_on_top(false);
    let _ = win.set_always_on_bottom(true);
}

/// Snap the (already collapsed) window to the capsule rectangle anchored at
/// the top-right of the remembered card position. No focus change.
fn snap_to_capsule(win: &tauri::WebviewWindow, app: &AppHandle, card_x: i32, card_y: i32) {
    let scale = monitor_scale_at(win, card_x, card_y);
    let (card_w, _) = window_size(app);
    let (cx, cy) = capsule_position_from_card(card_x, card_y, card_w, scale);
    pin_to_desktop(win);
    let _ = win.set_size(tauri::LogicalSize::new(CAPSULE_W, CAPSULE_H));
    let _ = win.set_position(Position::Physical(PhysicalPosition::new(cx, cy)));
    pin_to_desktop(win);
}

/// Focus the card without ever lifting it above other windows.
fn focus_on_desktop(win: &tauri::WebviewWindow) {
    pin_to_desktop(win);
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_focus();
    // show()/set_focus() must not change the z-order; bottom wins last.
    pin_to_desktop(win);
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

/// Hide the window through Win32 so it works even when the initial show went
/// through `show_without_focus` (which bypasses Tao's internal visible flag).
fn hide_window_now(win: &tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
            return;
        }
    }
    let _ = win.hide();
}

fn show_initial(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    ensure_window_state(&win, app);
    pin_to_desktop(&win);
    if COLLAPSED.load(Ordering::SeqCst) {
        let (card_x, card_y) = usable_card_position(&win, app).unwrap_or((0, 0));
        snap_to_capsule(&win, app, card_x, card_y);
        show_without_focus(&win);
    } else {
        show_without_focus(&win);
        pin_to_desktop(&win);
    }
}

fn show_capsule(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    COLLAPSED.store(true, Ordering::SeqCst);
    let (card_x, card_y) = usable_card_position(&win, app).unwrap_or((0, 0));
    snap_to_capsule(&win, app, card_x, card_y);
    let _ = win.show();
    let _ = win.set_focus();
    pin_to_desktop(&win);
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
    focus_on_desktop(&win);
}

fn collapse_window_inner(app: &AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "主窗口不存在".to_string())?;
    ensure_window_state(&win, app);
    if COLLAPSED.load(Ordering::SeqCst) {
        return Ok(());
    }
    // Remember where the card was before shrinking toward its top-right corner.
    let pos = win.outer_position().map_err(|e| e.to_string())?;
    let (card_x, card_y) = (pos.x, pos.y);
    save_window_state(
        app,
        SavedWindowState {
            x: card_x,
            y: card_y,
            collapsed: true,
        },
    );
    COLLAPSED.store(true, Ordering::SeqCst);
    let generation = MODE_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    pin_to_desktop(&win);
    // The CSS morph (card shrinks toward the top-right, capsule grows in at
    // the same corner) plays inside the still-full window. After it finishes,
    // snap the transparent remainder of the window away.
    emit_window_mode(app, "collapsed");
    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(MORPH_SNAP_MS));
        if MODE_GENERATION.load(Ordering::SeqCst) != generation
            || !COLLAPSED.load(Ordering::SeqCst)
        {
            return;
        }
        if let Some(win) = app_clone.get_webview_window("main") {
            snap_to_capsule(&win, &app_clone, card_x, card_y);
        }
    });
    Ok(())
}

fn expand_window_inner(app: &AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "主窗口不存在".to_string())?;
    ensure_window_state(&win, app);
    if !COLLAPSED.swap(false, Ordering::SeqCst) {
        // Already a card: just focus it on the desktop layer (shortcut / second launch).
        focus_on_desktop(&win);
        return Ok(());
    }
    // Cancel any pending "snap to capsule" timer from an interrupted collapse.
    MODE_GENERATION.fetch_add(1, Ordering::SeqCst);
    pin_to_desktop(&win);
    let (card_w, card_h) = window_size(app);
    let _ = win.set_size(tauri::LogicalSize::new(card_w, card_h));
    let saved = saved_window_state(app);
    let target = saved
        .filter(|state| position_is_usable(&win, app, state.x, state.y))
        .map(|state| (state.x, state.y))
        .or_else(|| default_position(&win, app));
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
    // Focus (keyboard) without lifting the window above other windows. The
    // capsule overlay stays at the same screen spot while the window expands
    // to the card rectangle, then the CSS morph grows the card toward bottom-left.
    focus_on_desktop(&win);
    emit_window_mode(app, "expanded");
    Ok(())
}

#[tauri::command]
fn hide_window(app: AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "主窗口不存在".to_string())?;
    hide_window_now(&win);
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
        hide_window_now(&win);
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
        hide_window_now(&win);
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
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .manage(SaveLock::default())
        .invoke_handler(tauri::generate_handler![
            load_todos,
            save_todos,
            export_todos,
            reveal_export,
            runtime_info,
            get_ui_state,
            set_opacity,
            set_typography,
            set_tags,
            set_corner_radii,
            set_window_size,
            set_autostart,
            hide_window,
            collapse_window,
            expand_window
        ])
        .setup(|app| {
            reconcile_autostart(app);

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
                    hide_window_now(&win_for_event);
                }
                WindowEvent::Moved(pos) => {
                    let _ = tx.send(*pos);
                }
                WindowEvent::Focused(false) => {
                    // 失焦后保持窗口在桌面底层；正在隐藏时不再重复置底。
                    if !COLLAPSED.load(Ordering::SeqCst)
                        && win_for_event.is_visible().unwrap_or(false)
                    {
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
