(() => {
  const tauri = window.__TAURI__;
  const invoke = tauri?.core?.invoke;
  const getCurrentWindow = tauri?.window?.getCurrentWindow;
  const logic = window.TodoLogic;
  const STORAGE_KEY = "todolite.todos";
  const TICK_MS = 10_000;

  const $ = (s) => document.querySelector(s);
  const wrapEl = $(".list-wrap");
  const formEl = $("#add-form");
  const inputEl = $("#add-input");
  const dailyToggle = $("#daily-toggle");
  const dailySectionEl = $("#daily-section");
  const singleSectionEl = $("#single-section");
  const dailyListEl = $("#daily-list");
  const singleListEl = $("#single-list");
  const dailyMetaEl = $("#daily-meta");
  const singleMetaEl = $("#single-meta");
  const emptyEl = $("#empty");
  const countEl = $("#count");
  const dateEl = $("#date");
  const clearBtn = $("#clear-done");
  const exportBtn = $("#export-btn");
  const closeBtn = $("#close-btn");
  const toastEl = $("#toast");
  const toastTextEl = $("#toast-text");
  const toastActionEl = $("#toast-action");

  const ICON_CHECK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const ICON_PIN =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
  const ICON_TRASH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6M14 11v6"/></svg>';

  let todos = [];
  let todayKey = logic.dateKey(new Date());
  let dailyMode = false;
  let justAddedId = null;
  let exporting = false;
  let lastExportPath = null;
  let toastTimer = null;
  let lastSaveErrorAt = 0;
  // 读取失败时置为 true：宁可本次修改不落盘，也不覆盖没读出来的原文件。
  let persistenceBlocked = false;

  const uid = () =>
    Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---------- 轻提示 ---------- */
  function hideToast() {
    toastEl.classList.remove("show");
    // 隐藏后不能再让 Tab 聚焦到「打开位置」并触发 Explorer。
    toastActionEl.hidden = true;
    toastActionEl.onclick = null;
    clearTimeout(toastTimer);
    toastTimer = null;
  }

  function showToast(text, opts = {}) {
    toastTextEl.textContent = text;
    toastEl.title = opts.title || "";
    if (opts.actionLabel && opts.onAction) {
      toastActionEl.hidden = false;
      toastActionEl.textContent = opts.actionLabel;
      toastActionEl.onclick = () => opts.onAction();
    } else {
      toastActionEl.hidden = true;
      toastActionEl.onclick = null;
    }
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, opts.duration ?? 3600);
  }

  /* ---------- 持久化 ---------- */
  async function load() {
    if (invoke) {
      try {
        const result = await invoke("load_todos");
        // 兼容旧版返回裸数组的情况
        if (Array.isArray(result)) {
          return { todos: result, warning: null, failed: false };
        }
        return {
          todos: Array.isArray(result?.todos) ? result.todos : [],
          warning: result?.warning || null,
          failed: false,
        };
      } catch (err) {
        console.error("load_todos failed:", err);
        return {
          todos: [],
          warning: null,
          failed: true,
          error: String(err?.message ?? err),
        };
      }
    }
    try {
      return {
        todos: JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"),
        warning: null,
        failed: false,
      };
    } catch {
      return {
        todos: [],
        warning: "浏览器本地数据无法解析，已从空列表开始",
        failed: false,
      };
    }
  }

  async function save() {
    if (invoke) {
      if (persistenceBlocked) {
        const now = Date.now();
        if (now - lastSaveErrorAt > 8000) {
          lastSaveErrorAt = now;
          showToast("待办数据尚未成功读取，本次修改未保存", { duration: 5000 });
        }
        return;
      }
      try {
        await invoke("save_todos", { todos });
      } catch (err) {
        console.error("save_todos failed:", err);
        // 不要静默吞掉保存失败：让用户知道这次修改可能没落盘。
        const now = Date.now();
        if (now - lastSaveErrorAt > 8000) {
          lastSaveErrorAt = now;
          showToast("保存失败，请确认磁盘可写后重试", { duration: 5000 });
        }
      }
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
    }
  }

  /* ---------- 新的一天：每日任务重置 ---------- */
  function updateDateLabel(date = new Date()) {
    dateEl.textContent = logic.formatDateLabel(date);
  }

  // 把跨天后的重置落到数据上；返回今天是否已经换了一天。
  function ensureToday(opts = {}) {
    const now = new Date();
    const key = logic.dateKey(now);
    if (key === todayKey) return false;
    todayKey = key;
    updateDateLabel(now);
    const dailyNeedsReset = todos.some(
      (t) => logic.isDaily(t) && (t.done || (t.doneOn && t.doneOn !== todayKey))
    );
    const changed = logic.normalizeTodos(todos, todayKey);
    render();
    if (changed) save();
    if (opts.notify && dailyNeedsReset) {
      showToast("新的一天，每日任务已重置", { duration: 3600 });
    }
    return true;
  }

  /* ---------- 渲染 ---------- */
  function buildItem(t) {
    const daily = logic.isDaily(t);
    const li = document.createElement("li");
    li.className =
      "item" +
      (t.done ? " done" : "") +
      (t.pinned ? " pinned" : "") +
      (daily ? " daily" : "") +
      (t.id === justAddedId ? " enter" : "");
    li.dataset.id = t.id;

    const check = document.createElement("button");
    check.type = "button";
    check.className = "check";
    check.innerHTML = ICON_CHECK;
    if (t.done) {
      check.title = daily ? "今日已完成，点击可恢复为待完成" : "标记为未完成";
    } else {
      check.title = "标记为完成";
    }
    check.setAttribute("aria-label", check.title);
    check.addEventListener("click", () => {
      const wasDone = t.done;
      const dateChanged = ensureToday({ notify: true });
      // 刚跨天时界面还是昨天的：昨天显示已完成的每日任务今天已自动变回
      // 待完成，这次「取消勾选」的意图已经达成，不需要再翻回已完成。
      if (dateChanged && wasDone && daily) return;
      // 其余情况把点击应用到今天：未完成 → 今天完成；单次已完成 → 取消完成。
      logic.toggleTodo(t, todayKey);
      commit();
    });

    const text = document.createElement("span");
    text.className = "text";
    text.textContent = t.text;
    if (daily) {
      text.title = t.done
        ? "每日任务 · 今天已完成，明天自动恢复为待完成"
        : "每日任务 · 今天完成后，明天自动恢复为待完成";
    }

    const actions = document.createElement("div");
    actions.className = "actions";

    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "act pin";
    pin.title = t.pinned ? "取消置顶" : "置顶";
    pin.setAttribute("aria-label", pin.title);
    pin.innerHTML = ICON_PIN;
    pin.addEventListener("click", () => {
      ensureToday({ notify: true });
      t.pinned = !t.pinned;
      commit();
    });

    const del = document.createElement("button");
    del.type = "button";
    del.className = "act del";
    del.title = "删除";
    del.setAttribute("aria-label", "删除");
    del.innerHTML = ICON_TRASH;
    del.addEventListener("click", () => removeItem(t.id, li));

    actions.append(pin, del);
    li.append(check, text, actions);
    return li;
  }

  function render() {
    const scrollTop = wrapEl.scrollTop;
    const { daily, single } = logic.groupTodos(todos);

    dailyListEl.innerHTML = "";
    singleListEl.innerHTML = "";
    const dailyFrag = document.createDocumentFragment();
    for (const t of daily) dailyFrag.appendChild(buildItem(t));
    dailyListEl.appendChild(dailyFrag);
    const singleFrag = document.createDocumentFragment();
    for (const t of single) singleFrag.appendChild(buildItem(t));
    singleListEl.appendChild(singleFrag);

    dailySectionEl.hidden = daily.length === 0;
    singleSectionEl.hidden = single.length === 0;
    if (daily.length) {
      const doneDaily = daily.filter((t) => t.done).length;
      dailyMetaEl.textContent =
        doneDaily === daily.length
          ? "今日全部完成 · 明日重置"
          : `已完成 ${doneDaily}/${daily.length} · 明日重置`;
    }
    if (single.length) {
      singleMetaEl.textContent = `${single.length} 项`;
    }

    const remaining = todos.filter((t) => !t.done).length;
    countEl.textContent = `剩余 ${remaining} 项`;

    const doneSingle = single.filter((t) => t.done).length;
    clearBtn.style.visibility = doneSingle > 0 ? "visible" : "hidden";
    clearBtn.disabled = doneSingle === 0;

    emptyEl.classList.toggle("show", todos.length === 0);
    wrapEl.scrollTop = scrollTop;

    if (justAddedId) {
      const added = wrapEl.querySelector(".item.enter");
      if (added) added.scrollIntoView({ block: "nearest" });
      justAddedId = null;
    }
  }

  function commit() {
    render();
    save();
  }

  /* ---------- 操作 ---------- */
  function removeItem(id, li) {
    li.classList.add("leaving");
    setTimeout(() => {
      ensureToday({ notify: true });
      todos = todos.filter((t) => t.id !== id);
      commit();
    }, 170);
  }

  function setDailyMode(on) {
    dailyMode = !!on;
    dailyToggle.setAttribute("aria-pressed", String(dailyMode));
    formEl.classList.toggle("daily-mode", dailyMode);
    inputEl.placeholder = dailyMode
      ? "添加每日任务，回车保存…"
      : "添加一项，回车保存…";
  }

  dailyToggle.addEventListener("click", () => {
    setDailyMode(!dailyMode);
    inputEl.focus();
  });

  formEl.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = inputEl.value.trim();
    if (!text) {
      inputEl.focus();
      return;
    }
    ensureToday({ notify: true });
    const item = logic.createTodo(text, {
      id: uid(),
      daily: dailyMode,
      createdAt: Date.now(),
    });
    todos.push(item);
    justAddedId = item.id;
    inputEl.value = "";
    commit();
    inputEl.focus();
  });

  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      inputEl.value = "";
      inputEl.blur();
    }
  });

  clearBtn.addEventListener("click", () => {
    ensureToday({ notify: true });
    const before = todos.length;
    todos = logic.clearCompleted(todos);
    const removed = before - todos.length;
    if (removed === 0) return;
    commit();
    showToast(
      `已清除 ${removed} 项已完成的单次待办`,
      { duration: 3000 }
    );
  });

  async function handleExport() {
    if (exporting) return;
    exporting = true;
    exportBtn.disabled = true;
    try {
      ensureToday({ notify: true });
      const stamp = logic.exportStamp(new Date());
      if (!invoke) {
        // 浏览器预览兜底：直接下载一份 JSON。
        const blob = new Blob([JSON.stringify(todos, null, 2)], {
          type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `TodoLite-待办备份-${stamp}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast("已下载备份文件");
        return;
      }
      const path = await invoke("export_todos", { todos, stamp });
      lastExportPath = String(path);
      const parent = lastExportPath.replace(/[\\/][^\\/]+$/, "");
      const dirName = parent.split(/[\\/]/).pop() || "";
      const where = /^downloads$/i.test(dirName)
        ? "「下载」文件夹"
        : `「${dirName || "导出"}」文件夹`;
      showToast(`已导出备份到${where}`, {
        title: lastExportPath,
        actionLabel: "打开位置",
        duration: 6500,
        onAction: async () => {
          try {
            await invoke("reveal_export", { path: lastExportPath });
          } catch (err) {
            console.error("reveal_export failed:", err);
            showToast("无法打开所在位置", { duration: 3000 });
          }
        },
      });
    } catch (err) {
      console.error("export failed:", err);
      showToast(`导出失败：${err?.message ?? err}`, { duration: 5500 });
    } finally {
      exporting = false;
      exportBtn.disabled = false;
    }
  }

  exportBtn.addEventListener("click", handleExport);

  closeBtn.addEventListener("click", () => {
    if (getCurrentWindow) getCurrentWindow().close();
  });

  /* ---------- 跨天监听 ---------- */
  setInterval(() => ensureToday({ notify: true }), TICK_MS);
  window.addEventListener("focus", () => {
    ensureToday({ notify: true });
    // 通过快捷键 / 托盘 / 再次启动把窗口唤出时，直接把光标放进输入框：
    // 呼出后第一件事敲字回车，就能记下一项。
    if (document.activeElement !== inputEl) inputEl.focus();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) ensureToday({ notify: true });
  });

  /* ---------- 启动 ---------- */
  async function init() {
    updateDateLabel(new Date());
    const loaded = await load();
    // 加载是异步的：重新取一次日期，避免加载途中跨过零点仍用昨天的键。
    const now = new Date();
    todayKey = logic.dateKey(now);
    updateDateLabel(now);

    todos = Array.isArray(loaded.todos)
      ? loaded.todos.filter(
          (t) =>
            t &&
            typeof t === "object" &&
            typeof t.id === "string" &&
            typeof t.text === "string"
          )
      : [];
    if (loaded.failed) persistenceBlocked = true;

    const dailyNeedsReset = todos.some(
      (t) => logic.isDaily(t) && (t.done || (t.doneOn && t.doneOn !== todayKey))
    );
    const changed = logic.normalizeTodos(todos, todayKey);
    if (changed && !persistenceBlocked) save();

    render();
    document.body.classList.add("ready");
    inputEl.focus();

    let hotkeyOk = true;
    if (invoke) {
      try {
        const info = await invoke("runtime_info");
        hotkeyOk = !!(info && info.hotkey);
      } catch (err) {
        console.error("runtime_info failed:", err);
      }
      if (!hotkeyOk) closeBtn.title = "隐藏到托盘";
    }

    if (loaded.failed) {
      setTimeout(
        () =>
          showToast(
            loaded.error || "读取待办失败，已暂停保存以免覆盖原数据",
            { duration: 8000 }
          ),
        400
      );
    } else if (loaded.warning) {
      setTimeout(() => showToast(loaded.warning, { duration: 8000 }), 400);
    } else if (!hotkeyOk) {
      setTimeout(
        () => showToast("全局快捷键未注册成功，可用托盘图标呼出", { duration: 6000 }),
        400
      );
    } else if (dailyNeedsReset) {
      setTimeout(
        () => showToast("新的一天，每日任务已重置", { duration: 3600 }),
        400
      );
    }
  }

  init();
})();
