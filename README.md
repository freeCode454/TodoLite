# TodoLite

一个贴边的轻量桌面待办小组件：无边框、半透明、置顶显示在桌面右侧，回车即记，数据只存在本地。

## 功能（MVP）

- 新增待办：输入一行，回车 / 点 `+` 保存
- 完成 / 取消完成：点左侧圆点
- 置顶 / 取消置顶：悬停后点图钉，置顶项排在最前
- 删除单条：悬停后点垃圾桶（带滑出动画）
- 清除已完成：底栏按钮，仅有已完成项时出现
- 排序规则：未完成在前 → 置顶优先 → 最新在前
- 本地持久化：原子写入 JSON，不联网、不登录
- 暗色模式：跟随系统 `prefers-color-scheme`
- 拖动：按住顶部栏可拖到任意位置

## 运行

```bash
npm install
npm run dev      # 开发模式
npm run build    # 打包（产物在 src-tauri/target/release/bundle/nsis/）
```

需要本机有 Rust 工具链（已具备）与 WebView2（Win10/11 自带）。

## 数据位置

`%APPDATA%\com.todolite.app\todos.json`

```json
[
  { "id": "m4x1a2b3c", "text": "交周报", "done": false, "pinned": true, "createdAt": 1766450000000 }
]
```

## 目录结构

```
TodoLite/
├── src/                     前端（纯 HTML/CSS/JS，无打包器）
│   ├── index.html
│   ├── style.css
│   └── main.js
├── src-tauri/               Rust 后端
│   ├── src/main.rs          load_todos / save_todos + 贴边定位
│   ├── tauri.conf.json      窗口：无边框 / 透明 / 置顶 / 不占任务栏
│   ├── capabilities/        权限声明
│   └── icons/
└── scripts/gen_icon.py      图标生成脚本
```

## 后续可迭代方向

1. **全局快捷键呼出**：`tauri-plugin-global-shortcut`，按 `Alt+Space` 显示/隐藏
2. **托盘常驻**：`tauri-plugin-tray`，关闭窗口改为隐藏到托盘
3. **自然语言时间**：输入「明天 15:00 交周报」自动解析出提醒时间
4. **到点提醒**：系统通知 + 定时器
5. **开机自启**：`tauri-plugin-autostart`
6. **记忆窗口位置**：拖动后保存坐标，下次启动还原
