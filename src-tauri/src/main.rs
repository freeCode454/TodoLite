#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{Manager, PhysicalPosition, Position};

#[derive(Serialize, Deserialize, Clone)]
struct Todo {
    id: String,
    text: String,
    done: bool,
    pinned: bool,
    #[serde(rename = "createdAt")]
    created_at: u64,
}

fn store_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("todos.json"))
}

#[tauri::command]
fn load_todos(app: tauri::AppHandle) -> Vec<Todo> {
    let Some(path) = store_path(&app) else {
        return vec![];
    };
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

#[tauri::command]
fn save_todos(app: tauri::AppHandle, todos: Vec<Todo>) -> Result<(), String> {
    let path = store_path(&app).ok_or_else(|| "cannot resolve app data dir".to_string())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&todos).map_err(|e| e.to_string())?;
    // 原子写：先写临时文件再替换，避免写一半断电导致数据损坏
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

fn position_to_edge(app: &tauri::AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    // 隐藏创建时窗口尺寸可能退化为最小值，显示前显式恢复
    let _ = win.set_size(tauri::LogicalSize::new(336.0, 456.0));
    if let Ok(Some(monitor)) = win.primary_monitor() {
        let scale = monitor.scale_factor();
        let msize = monitor.size();
        // 与 tauri.conf.json 中的逻辑尺寸保持一致
        let w = (336.0 * scale) as i32;
        let h = (456.0 * scale) as i32;
        let margin = (20.0 * scale) as i32;
        let x = msize.width as i32 - w - margin;
        let y = (msize.height as i32 - h) / 2 - (msize.height as i32 / 14);
        let _ = win.set_position(Position::Physical(PhysicalPosition::new(x, y)));
    }
    let _ = win.show();
}

fn main() {
    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![load_todos, save_todos])
        .build(tauri::generate_context!())
        .expect("error while building TodoLite");

    app.run(|app_handle, event| {
        // setup 阶段窗口尚未创建完成，等事件循环就绪后再定位并显示
        if let tauri::RunEvent::Ready = event {
            position_to_edge(app_handle);
        }
    });
}
