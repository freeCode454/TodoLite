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
  const importBtn = $("#import-btn");
  const importFileEl = $("#import-file");
  const exportBtn = $("#export-btn");
  const opacityBtn = $("#opacity-btn");
  const collapseBtn = $("#collapse-btn");
  const closeBtn = $("#close-btn");
  const capsuleEl = $("#capsule");
  const capsuleMetaEl = $("#capsule-meta");
  const opacityPanelEl = $("#opacity-panel");
  const opacityRangeEl = $("#opacity-range");
  const opacityValueEl = $("#opacity-value");
  const autostartToggle = $("#autostart-toggle");
  const toastEl = $("#toast");
  const toastTextEl = $("#toast-text");
  const toastActionEl = $("#toast-action");

  const ICON_CHECK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const ICON_REPEAT =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';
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
  // 胶囊形态（右上角）与卡片形态（桌面底层）之间切换。
  let capsuleMode = false;
  let opacityPercent = 100;
  let opacitySaveTimer = null;
  let opacityPanelHideTimer = null;
  let pendingNotice = null;
  let justToggledId = null;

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
    // 胶囊太小，放不下提示：先记下来，展开成卡片时再显示。
    if (capsuleMode) {
      pendingNotice = { text, duration: opts.duration ?? 3600 };
      return;
    }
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

  /* ---------- 胶囊形态 / 不透明度 ---------- */
  function updateCapsule() {
    const remaining = todos.filter((t) => !t.done).length;
    const allDone = todos.length > 0 && remaining === 0;
    capsuleEl.classList.toggle("done", allDone);
    const daily = todos.filter((t) => logic.isDaily(t));
    const progressBase = daily.length ? daily : todos;
    const progress = progressBase.length
      ? progressBase.filter((t) => t.done).length / progressBase.length
      : 0;
    capsuleEl.style.setProperty("--capsule-progress", progress.toFixed(3));
    if (todos.length === 0) {
      capsuleMetaEl.textContent = "还没有待办";
    } else if (allDone) {
      capsuleMetaEl.textContent = "全部完成";
    } else {
      capsuleMetaEl.textContent = `剩 ${remaining} 项`;
    }
    capsuleEl.setAttribute(
      "aria-label",
      `展开今日待办（${capsuleMetaEl.textContent}）`
    );
  }

  function applyMode(collapsed) {
    const next = !!collapsed;
    if (next === capsuleMode) {
      if (next) updateCapsule();
      return;
    }
    capsuleMode = next;
    document.body.classList.toggle("capsule-mode", capsuleMode);
    if (capsuleMode) {
      closeOpacityPanel();
      hideToast();
      updateCapsule();
      if (document.activeElement !== capsuleEl) {
        capsuleEl.focus({ preventScroll: true });
      }
    } else {
      updateCapsule();
      if (pendingNotice) {
        const notice = pendingNotice;
        pendingNotice = null;
        showToast(notice.text, { duration: notice.duration });
      }
      requestAnimationFrame(() => {
        if (!capsuleMode && document.hasFocus()) inputEl.focus();
      });
    }
  }

  function applyOpacity(value, opts = {}) {
    const n = Number(value);
    const percent = Math.min(
      100,
      Math.max(45, Math.round(Number.isFinite(n) ? n : 100))
    );
    opacityPercent = percent;
    document.documentElement.style.setProperty(
      "--widget-opacity",
      String(percent / 100)
    );
    opacityRangeEl.value = String(percent);
    opacityRangeEl.style.setProperty(
      "--range-fill",
      `${((percent - 45) / 55) * 100}%`
    );
    opacityValueEl.textContent = `${percent}%`;
    if (opts.persist) {
      // 立即在 localStorage 镜像一份，再立刻异步写入 settings.json。
      try {
        localStorage.setItem("todolite.opacity", String(percent));
      } catch {
        /* 浏览器预览兜底，忽略存储失败 */
      }
      scheduleOpacitySave();
    }
  }

  async function persistOpacity() {
    clearTimeout(opacitySaveTimer);
    opacitySaveTimer = null;
    const percent = opacityPercent;
    try {
      localStorage.setItem("todolite.opacity", String(percent));
    } catch {
      /* 浏览器预览兜底，忽略存储失败 */
    }
    if (!invoke) return;
    try {
      await invoke("set_opacity", { opacity: percent / 100 });
    } catch (err) {
      console.error("set_opacity failed:", err);
      showToast("透明度保存失败", { duration: 3000 });
    }
  }

  function scheduleOpacitySave() {
    clearTimeout(opacitySaveTimer);
    opacitySaveTimer = setTimeout(persistOpacity, 150);
  }

  function flushOpacitySave() {
    if (!opacitySaveTimer) return;
    clearTimeout(opacitySaveTimer);
    opacitySaveTimer = null;
    persistOpacity();
  }

  function openOpacityPanel() {
    if (capsuleMode) return;
    clearTimeout(opacityPanelHideTimer);
    opacityPanelHideTimer = null;
    opacityPanelEl.hidden = false;
    opacityBtn.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => opacityPanelEl.classList.add("open"));
  }

  function closeOpacityPanel() {
    if (opacityPanelEl.hidden) return;
    opacityBtn.setAttribute("aria-expanded", "false");
    opacityPanelEl.classList.remove("open");
    clearTimeout(opacityPanelHideTimer);
    opacityPanelHideTimer = setTimeout(() => {
      opacityPanelHideTimer = null;
      if (!opacityPanelEl.classList.contains("open")) {
        opacityPanelEl.hidden = true;
      }
    }, 220);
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
      (t) => logic.isDaily(t) && t.done && t.doneOn !== todayKey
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
      (t.id === justToggledId ? " toggled" : "") +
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
      justToggledId = t.id;
      commit();
    });

    const text = document.createElement("span");
    text.className = "text";
    text.textContent = t.text;
    text.title = daily
      ? t.done
        ? "每日任务 · 双击编辑，今天已完成，明天自动恢复"
        : "每日任务 · 双击编辑，今天完成后明天自动恢复"
      : "双击编辑";
    text.addEventListener("dblclick", () => startInlineEdit(t, li, text));

    const actions = document.createElement("div");
    actions.className = "actions";

    const repeat = document.createElement("button");
    repeat.type = "button";
    repeat.className = "act repeat";
    repeat.title = daily ? "改为单次待办" : "设为每日必做";
    repeat.setAttribute("aria-label", repeat.title);
    repeat.innerHTML = ICON_REPEAT;
    repeat.addEventListener("click", () => {
      ensureToday({ notify: true });
      if (logic.isDaily(t)) {
        t.repeat = null;
        t.doneOn = null;
        showToast("已改为单次待办", { duration: 2400 });
      } else {
        t.repeat = "daily";
        t.doneOn = t.done ? todayKey : null;
        showToast("已设为每日必做", { duration: 2400 });
      }
      commit();
    });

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

    actions.append(repeat, pin, del);
    li.append(check, text, actions);
    return li;
  }

  function startInlineEdit(todo, li, textEl) {
    if (li.querySelector(".edit-input")) return;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "edit-input";
    input.value = todo.text;
    input.maxLength = 120;
    input.spellcheck = false;
    input.setAttribute("aria-label", "编辑待办内容");

    let finished = false;
    const finish = (saveChanges, restoreFocus) => {
      if (finished) return;
      finished = true;
      const next = input.value.trim();
      if (saveChanges && next && next !== todo.text) {
        ensureToday({ notify: true });
        todo.text = next;
        commit();
      } else {
        render();
      }
      if (restoreFocus) {
        const target = wrapEl.querySelector(
          `.item[data-id="${CSS.escape(todo.id)}"] .check`
        );
        if (target) target.focus({ preventScroll: true });
      }
    };

    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true, true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false, true);
      }
    });
    input.addEventListener("blur", () => finish(true, false));

    textEl.replaceWith(input);
    input.focus();
    input.select();
  }

  function captureFocus() {
    const active = document.activeElement;
    if (!active || !wrapEl.contains(active)) return null;
    const li = active.closest(".item");
    if (!li || !li.dataset.id) return null;
    for (const cls of ["check", "repeat", "pin", "del"]) {
      if (active.classList.contains(cls)) {
        return { id: li.dataset.id, selector: `.${cls}` };
      }
    }
    return null;
  }

  function render() {
    const scrollTop = wrapEl.scrollTop;
    const focusState = captureFocus();
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    // FLIP：先记住旧位置，重排后把位移补成动画，让完成/置顶/删除后的排序变化是滑过去的。
    const oldRects = new Map();
    if (!capsuleMode && !reduceMotion) {
      for (const el of wrapEl.querySelectorAll(".item[data-id]")) {
        oldRects.set(el.dataset.id, el.getBoundingClientRect());
      }
    }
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
      dailyMetaEl.textContent = `${doneDaily}/${daily.length}`;
      dailyMetaEl.title =
        doneDaily === daily.length
          ? "今日全部完成，明日自动重置"
          : `已完成 ${doneDaily}/${daily.length}，明日自动重置`;
    }
    if (single.length) {
      singleMetaEl.textContent = `${single.length} 项`;
      singleMetaEl.title = `共 ${single.length} 项单次待办`;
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
    } else if (focusState) {
      const target = wrapEl.querySelector(
        `.item[data-id="${CSS.escape(focusState.id)}"] ${focusState.selector}`
      );
      if (target) target.focus({ preventScroll: true });
    }

    if (oldRects.size) {
      for (const el of wrapEl.querySelectorAll(".item[data-id]")) {
        const before = oldRects.get(el.dataset.id);
        if (!before || typeof el.animate !== "function") continue;
        const after = el.getBoundingClientRect();
        if (after.width === 0) continue;
        const dx = before.left - after.left;
        const dy = before.top - after.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        el.animate(
          [
            { transform: `translate(${dx}px, ${dy}px)` },
            { transform: "translate(0, 0)" },
          ],
          {
            duration: 320,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          }
        );
      }
    }
    justToggledId = null;
    updateCapsule();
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
      const idx = todos.findIndex((t) => t.id === id);
      if (idx === -1) return;
      const snapshot = { ...todos[idx] };
      todos.splice(idx, 1);
      commit();
      const shortText =
        snapshot.text.length > 12
          ? `${snapshot.text.slice(0, 12)}…`
          : snapshot.text;
      showToast(`已删除「${shortText}」`, {
        actionLabel: "撤销",
        duration: 5000,
        onAction: () => {
          ensureToday({ notify: false });
          if (todos.some((t) => t.id === snapshot.id)) {
            hideToast();
            return;
          }
          const insertAt = Math.min(idx, todos.length);
          todos.splice(insertAt, 0, snapshot);
          logic.normalizeTodos(todos, todayKey);
          hideToast();
          commit();
        },
      });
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

  async function handleImportFile(file) {
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      const incoming = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.todos)
          ? parsed.todos
          : null;
      if (!incoming) {
        showToast("备份文件格式不正确，需要待办列表 JSON", { duration: 4500 });
        return;
      }
      ensureToday({ notify: true });
      const { merged, added, skipped } = logic.mergeImportedTodos(
        todos,
        incoming
      );
      if (added === 0) {
        showToast(
          skipped > 0
            ? `没有新待办可导入（跳过 ${skipped} 项重复或无效）`
            : "备份文件中没有待办事项",
          { duration: 3600 }
        );
        return;
      }
      todos = merged;
      logic.normalizeTodos(todos, todayKey);
      commit();
      showToast(
        skipped > 0
          ? `已导入 ${added} 项（跳过 ${skipped} 项重复或无效）`
          : `已导入 ${added} 项待办`,
        { duration: 4000 }
      );
    } catch (err) {
      console.error("import failed:", err);
      showToast("导入失败：无法解析 JSON 文件", { duration: 4500 });
    }
  }

  importBtn.addEventListener("click", () => {
    importFileEl.value = "";
    importFileEl.click();
  });

  importFileEl.addEventListener("change", () => {
    const file = importFileEl.files && importFileEl.files[0];
    if (file) handleImportFile(file);
  });

  exportBtn.addEventListener("click", handleExport);

  closeBtn.addEventListener("click", () => {
    if (getCurrentWindow) getCurrentWindow().close();
  });

  /* ---------- 胶囊 / 不透明度交互 ---------- */
  opacityBtn.addEventListener("click", () => {
    if (opacityPanelEl.hidden) openOpacityPanel();
    else closeOpacityPanel();
  });
  opacityRangeEl.addEventListener("input", () => {
    applyOpacity(opacityRangeEl.value, { persist: true });
  });
  opacityRangeEl.addEventListener("change", () => {
    applyOpacity(opacityRangeEl.value, { persist: true });
    // 松开滑块的那一刻立即落盘，不等防抖，避免随后马上退出丢失设置。
    persistOpacity();
  });
  autostartToggle.addEventListener("change", async () => {
    const desired = autostartToggle.checked;
    autostartToggle.disabled = true;
    try {
      if (invoke) {
        await invoke("set_autostart", { enabled: desired });
      } else {
        localStorage.setItem("todolite.autostart", String(desired));
      }
    } catch (err) {
      console.error("set_autostart failed:", err);
      autostartToggle.checked = !desired;
      showToast(`设置开机自启失败：${err?.message ?? err}`, {
        duration: 4000,
      });
    } finally {
      autostartToggle.disabled = false;
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (opacityPanelEl.hidden) return;
    if (opacityPanelEl.contains(e.target) || opacityBtn.contains(e.target)) return;
    closeOpacityPanel();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !opacityPanelEl.hidden) closeOpacityPanel();
  });
  collapseBtn.addEventListener("click", async () => {
    closeOpacityPanel();
    if (!invoke) {
      applyMode(true);
      return;
    }
    try {
      await invoke("collapse_window");
      if (!capsuleMode) applyMode(true);
    } catch (err) {
      console.error("collapse_window failed:", err);
      showToast("收起失败，请重试", { duration: 3000 });
    }
  });
  capsuleEl.addEventListener("click", async () => {
    if (!invoke) {
      applyMode(false);
      return;
    }
    try {
      await invoke("expand_window");
      if (capsuleMode) applyMode(false);
    } catch (err) {
      console.error("expand_window failed:", err);
    }
  });
  if (tauri?.event?.listen) {
    tauri.event
      .listen("window-mode", (event) => {
        applyMode(event.payload === "collapsed");
      })
      .catch((err) => console.error("window-mode listen failed:", err));
  }

  /* ---------- 跨天监听 ---------- */
  setInterval(() => ensureToday({ notify: true }), TICK_MS);
  window.addEventListener("focus", () => {
    ensureToday({ notify: true });
    // 通过快捷键 / 托盘 / 再次启动把窗口唤出时，直接把光标放进输入框：
    // 呼出后第一件事敲字回车，就能记下一项。胶囊形态下聚焦胶囊本身。
    if (capsuleMode) {
      if (document.activeElement !== capsuleEl) {
        capsuleEl.focus({ preventScroll: true });
      }
      return;
    }
    if (document.activeElement !== inputEl) inputEl.focus();
  });
  window.addEventListener("blur", () => {
    // 失焦后窗口会退回桌面底层：收掉浮层，并让输入框/按钮失去焦点，
    // 避免卡片明明不在前台却还留着蓝色聚焦框。
    flushOpacitySave();
    closeOpacityPanel();
    const active = document.activeElement;
    if (active && typeof active.blur === "function") active.blur();
  });
  window.addEventListener("pagehide", flushOpacitySave);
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

    let storedOpacity = NaN;
    let storedAutostart = null;
    try {
      storedOpacity = Number(localStorage.getItem("todolite.opacity"));
      storedAutostart = localStorage.getItem("todolite.autostart");
    } catch {
      /* 浏览器预览兜底，忽略存储读取失败 */
    }
    const hasStoredOpacity =
      Number.isFinite(storedOpacity) && storedOpacity >= 45 && storedOpacity <= 100;

    let uiState = {
      collapsed: false,
      opacity: hasStoredOpacity ? storedOpacity / 100 : 1,
      opacitySaved: false,
      autostart: storedAutostart !== "false",
    };
    if (invoke) {
      try {
        const state = await invoke("get_ui_state");
        if (state && typeof state === "object") uiState = { ...uiState, ...state };
      } catch (err) {
        console.error("get_ui_state failed:", err);
      }
    }
    let startOpacity = Number(uiState.opacity);
    if (!Number.isFinite(startOpacity) || startOpacity <= 0) startOpacity = 1;
    // settings.json 丢失或损坏时，用 localStorage 镜像兜底，并立即补写回设置文件。
    if (!uiState.opacitySaved && hasStoredOpacity) {
      startOpacity = storedOpacity / 100;
    }
    applyOpacity(Math.round(startOpacity * 100));
    if (invoke && !uiState.opacitySaved && hasStoredOpacity) persistOpacity();
    autostartToggle.checked = uiState.autostart !== false;
    if (uiState.collapsed || window.innerWidth <= 240) applyMode(true);

    const dailyNeedsReset = todos.some(
      (t) => logic.isDaily(t) && t.done && t.doneOn !== todayKey
    );
    const changed = logic.normalizeTodos(todos, todayKey);
    if (changed && !persistenceBlocked) save();

    render();
    document.body.classList.add("ready");
    // 启动时卡片安静地贴在桌面底层，不抢焦点、也不显示假聚焦的蓝框；
    // 用户点击卡片或快捷键唤出时，window 的 focus 事件会把光标放进输入框。
    if (!capsuleMode && document.hasFocus()) inputEl.focus();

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
