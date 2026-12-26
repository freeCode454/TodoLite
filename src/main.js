(() => {
  const tauri = window.__TAURI__;
  const invoke = tauri?.core?.invoke;
  const getCurrentWindow = tauri?.window?.getCurrentWindow;
  const logic = window.TodoLogic;
  const STORAGE_KEY = "todolite.todos";
  const TICK_MS = 10_000;

  const $ = (s) => document.querySelector(s);
  const cardEl = $(".card");
  const wrapEl = $(".list-wrap");
  const tagRailEl = $("#tag-rail");
  const tagRailListEl = $("#tag-rail-list");
  const tagRailAddEl = $("#tag-rail-add");
  const settingsTagListEl = $("#settings-tag-list");
  const tagInputEl = $("#tag-input");
  const tagAddBtnEl = $("#tag-add-btn");
  const tagMenuEl = $("#tag-menu");
  const emptyTitleEl = $("#empty-title");
  const emptyHintEl = $("#empty-hint");
  const dailySectionEl = $("#daily-section");
  const singleSectionEl = $("#single-section");
  const dailyListEl = $("#daily-list");
  const singleListEl = $("#single-list");
  const dailyMetaEl = $("#daily-meta");
  const singleMetaEl = $("#single-meta");
  const emptyEl = $("#empty");
  const dateEl = $("#date");
  const clearBtn = $("#clear-done");
  const importBtn = $("#import-btn");
  const importFileEl = $("#import-file");
  const exportBtn = $("#export-btn");
  const addToggleBtn = $("#add-toggle");
  const settingsBtn = $("#settings-btn");
  const hideBtn = $("#hide-btn");
  const collapseBtn = $("#collapse-btn");
  const capsuleEl = $("#capsule");
  const settingsPanelEl = $("#settings-panel");
  const fontFamilyEl = $("#font-family");
  const fontSizeRangeEl = $("#font-size-range");
  const fontSizeValueEl = $("#font-size-value");
  const opacityRangeEl = $("#opacity-range");
  const opacityValueEl = $("#opacity-value");
  const cardRadiusRangeEl = $("#card-radius-range");
  const cardRadiusValueEl = $("#card-radius-value");
  const capsuleRadiusRangeEl = $("#capsule-radius-range");
  const capsuleRadiusValueEl = $("#capsule-radius-value");
  const widthInputEl = $("#width-input");
  const heightInputEl = $("#height-input");
  const sizeValueEl = $("#size-value");
  const autostartToggle = $("#autostart-toggle");
  const toastEl = $("#toast");
  const toastTextEl = $("#toast-text");
  const toastActionEl = $("#toast-action");

  const FONT_STACKS = {
    system:
      '"Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif',
    yahei:
      '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif',
    song: '"Songti SC", "SimSun", "NSimSun", "Noto Serif CJK SC", serif',
    mono: '"Cascadia Mono", "Consolas", "SFMono-Regular", "Microsoft YaHei UI", monospace',
  };
  const MIN_FONT_SIZE = 10.5;
  const MAX_FONT_SIZE = 16;
  const DEFAULT_FONT_SIZE = 12.5;
  const MIN_WINDOW_W = 280;
  const MAX_WINDOW_W = 560;
  const MIN_WINDOW_H = 360;
  const MAX_WINDOW_H = 760;
  const DEFAULT_WINDOW_W = 336;
  const DEFAULT_WINDOW_H = 456;
  const MIN_RADIUS = 0;
  const MAX_RADIUS = 24;
  const DEFAULT_CARD_RADIUS = 0;
  const DEFAULT_CAPSULE_RADIUS = 0;
  const DEFAULT_TAGS = ["学习", "日常"];
  const MAX_TAGS = 12;
  const MAX_TAG_CHARS = 8;

  const ICON_CHECK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const ICON_REPEAT =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';
  const ICON_PIN =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
  const ICON_TRASH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6M14 11v6"/></svg>';
  const ICON_TAG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7" cy="7" r="1.2"/></svg>';

  let todos = [];
  let todayKey = logic.dateKey(new Date());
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
  let fontFamily = "system";
  let fontSize = DEFAULT_FONT_SIZE;
  let fontSaveTimer = null;
  let cardRadius = DEFAULT_CARD_RADIUS;
  let capsuleRadius = DEFAULT_CAPSULE_RADIUS;
  let radiusSaveTimer = null;
  let windowWidth = DEFAULT_WINDOW_W;
  let windowHeight = DEFAULT_WINDOW_H;
  let tags = DEFAULT_TAGS.slice();
  let activeTag = null;
  let tagMenuTodoId = null;
  let settingsPanelHideTimer = null;
  let pendingNotice = null;
  let justToggledId = null;
  let capsuleDragStart = null;
  let suppressCapsuleClick = false;
  let suppressCapsuleTimer = null;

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
    const summary =
      todos.length === 0
        ? "还没有待办"
        : allDone
          ? "全部完成"
          : `剩 ${remaining} 项`;
    capsuleEl.setAttribute("aria-label", `展开今日待办（${summary}）`);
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
      closeTagMenu();
      closeSettingsPanel();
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

  /* ---------- 字体 / 字号 ---------- */
  function applyTypography(family, size, opts = {}) {
    const nextFamily = FONT_STACKS[family] ? family : "system";
    const rawSize = Number(size);
    const nextSize = Math.min(
      MAX_FONT_SIZE,
      Math.max(
        MIN_FONT_SIZE,
        Math.round(
          (Number.isFinite(rawSize) ? rawSize : DEFAULT_FONT_SIZE) * 2
        ) / 2
      )
    );
    fontFamily = nextFamily;
    fontSize = nextSize;
    document.documentElement.style.setProperty(
      "--app-font",
      FONT_STACKS[nextFamily]
    );
    document.documentElement.style.setProperty("--font-size", `${nextSize}px`);
    fontFamilyEl.value = nextFamily;
    fontSizeRangeEl.value = String(nextSize);
    fontSizeRangeEl.style.setProperty(
      "--range-fill",
      `${((nextSize - MIN_FONT_SIZE) / (MAX_FONT_SIZE - MIN_FONT_SIZE)) * 100}%`
    );
    fontSizeValueEl.textContent = `${nextSize}px`;
    if (opts.persist) {
      try {
        localStorage.setItem("todolite.fontFamily", nextFamily);
        localStorage.setItem("todolite.fontSize", String(nextSize));
      } catch {
        /* 浏览器预览兜底，忽略存储失败 */
      }
      scheduleFontSave();
    }
  }

  async function persistTypography() {
    clearTimeout(fontSaveTimer);
    fontSaveTimer = null;
    try {
      localStorage.setItem("todolite.fontFamily", fontFamily);
      localStorage.setItem("todolite.fontSize", String(fontSize));
    } catch {
      /* 浏览器预览兜底，忽略存储失败 */
    }
    if (!invoke) return;
    try {
      await invoke("set_typography", { family: fontFamily, size: fontSize });
    } catch (err) {
      console.error("set_typography failed:", err);
      showToast("字体设置保存失败", { duration: 3000 });
    }
  }

  function scheduleFontSave() {
    clearTimeout(fontSaveTimer);
    fontSaveTimer = setTimeout(persistTypography, 150);
  }

  function flushFontSave() {
    if (!fontSaveTimer) return;
    clearTimeout(fontSaveTimer);
    fontSaveTimer = null;
    persistTypography();
  }

  /* ---------- 窗口尺寸 ---------- */
  function applyWindowSize(width, height, opts = {}) {
    const rawW = Number(width);
    const rawH = Number(height);
    const nextW = Math.min(
      MAX_WINDOW_W,
      Math.max(
        MIN_WINDOW_W,
        Math.round(Number.isFinite(rawW) ? rawW : windowWidth)
      )
    );
    const nextH = Math.min(
      MAX_WINDOW_H,
      Math.max(
        MIN_WINDOW_H,
        Math.round(Number.isFinite(rawH) ? rawH : windowHeight)
      )
    );
    windowWidth = nextW;
    windowHeight = nextH;
    widthInputEl.value = String(nextW);
    heightInputEl.value = String(nextH);
    sizeValueEl.textContent = `${nextW} × ${nextH}`;
    if (opts.persist) {
      try {
        localStorage.setItem("todolite.windowWidth", String(nextW));
        localStorage.setItem("todolite.windowHeight", String(nextH));
      } catch {
        /* 浏览器预览兜底，忽略存储失败 */
      }
      if (invoke) {
        invoke("set_window_size", { width: nextW, height: nextH }).catch(
          (err) => {
            console.error("set_window_size failed:", err);
            showToast("窗口尺寸保存失败", { duration: 3000 });
          }
        );
      }
    }
  }

  /* ---------- 边框弧度（卡片 / 胶囊分开） ---------- */
  function clampRadius(value, fallback) {
    const raw = Number(value);
    return Math.min(
      MAX_RADIUS,
      Math.max(
        MIN_RADIUS,
        Math.round(Number.isFinite(raw) ? raw : fallback)
      )
    );
  }

  function applyCornerRadii(cardValue, capsuleValue, opts = {}) {
    const nextCard = clampRadius(cardValue, cardRadius);
    const nextCapsule = clampRadius(capsuleValue, capsuleRadius);
    cardRadius = nextCard;
    capsuleRadius = nextCapsule;
    document.documentElement.style.setProperty("--card-radius", `${nextCard}px`);
    document.documentElement.style.setProperty(
      "--capsule-radius",
      `${nextCapsule}px`
    );
    for (const [rangeEl, valueEl, value] of [
      [cardRadiusRangeEl, cardRadiusValueEl, nextCard],
      [capsuleRadiusRangeEl, capsuleRadiusValueEl, nextCapsule],
    ]) {
      rangeEl.value = String(value);
      rangeEl.style.setProperty(
        "--range-fill",
        `${((value - MIN_RADIUS) / (MAX_RADIUS - MIN_RADIUS)) * 100}%`
      );
      valueEl.textContent = `${value}px`;
    }
    if (opts.persist) {
      try {
        localStorage.setItem("todolite.cardRadius", String(nextCard));
        localStorage.setItem("todolite.capsuleRadius", String(nextCapsule));
      } catch {
        /* 浏览器预览兜底，忽略存储失败 */
      }
      scheduleRadiusSave();
    }
  }

  async function persistCornerRadii() {
    clearTimeout(radiusSaveTimer);
    radiusSaveTimer = null;
    try {
      localStorage.setItem("todolite.cardRadius", String(cardRadius));
      localStorage.setItem("todolite.capsuleRadius", String(capsuleRadius));
    } catch {
      /* 浏览器预览兜底，忽略存储失败 */
    }
    if (!invoke) return;
    try {
      await invoke("set_corner_radii", {
        cardRadius,
        capsuleRadius,
      });
    } catch (err) {
      console.error("set_corner_radii failed:", err);
      showToast("圆角设置保存失败", { duration: 3000 });
    }
  }

  function scheduleRadiusSave() {
    clearTimeout(radiusSaveTimer);
    radiusSaveTimer = setTimeout(persistCornerRadii, 150);
  }

  function flushRadiusSave() {
    if (!radiusSaveTimer) return;
    clearTimeout(radiusSaveTimer);
    radiusSaveTimer = null;
    persistCornerRadii();
  }

  /* ---------- 分类标签 ---------- */
  function normalizeTags(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const item of raw) {
      if (typeof item !== "string") continue;
      const tag = Array.from(item.trim()).slice(0, MAX_TAG_CHARS).join("");
      if (!tag || out.includes(tag)) continue;
      out.push(tag);
      if (out.length >= MAX_TAGS) break;
    }
    return out;
  }

  function renderTagRail() {
    const hasTags = tags.length > 0;
    cardEl.classList.toggle("has-tags", hasTags);
    tagRailEl.hidden = !hasTags;
    const scrollTop = tagRailListEl.scrollTop;
    tagRailListEl.innerHTML = "";
    if (!hasTags) return;

    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "tag-tab" + (activeTag ? "" : " active");
    allBtn.textContent = "全部";
    allBtn.title = "查看全部待办";
    allBtn.setAttribute("aria-pressed", String(!activeTag));
    allBtn.addEventListener("click", () => {
      activeTag = null;
      render();
    });
    tagRailListEl.appendChild(allBtn);

    for (const tag of tags) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tag-tab" + (activeTag === tag ? " active" : "");
      btn.textContent = tag;
      btn.title = `筛选「${tag}」`;
      btn.setAttribute("aria-pressed", String(activeTag === tag));
      btn.addEventListener("click", () => {
        activeTag = activeTag === tag ? null : tag;
        render();
      });
      tagRailListEl.appendChild(btn);
    }
    tagRailListEl.scrollTop = scrollTop;
  }

  function renderSettingsTags() {
    settingsTagListEl.innerHTML = "";
    if (tags.length === 0) {
      const empty = document.createElement("span");
      empty.className = "tag-empty";
      empty.textContent = "暂无标签，添加后会显示在卡片左侧";
      settingsTagListEl.appendChild(empty);
      return;
    }
    for (const tag of tags) {
      const chip = document.createElement("span");
      chip.className = "tag-chip";
      const label = document.createElement("span");
      label.textContent = tag;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "tag-chip-remove";
      remove.textContent = "×";
      remove.title = `删除标签「${tag}」`;
      remove.setAttribute("aria-label", remove.title);
      remove.addEventListener("click", () => removeTag(tag));
      chip.append(label, remove);
      settingsTagListEl.appendChild(chip);
    }
  }

  async function persistTags() {
    try {
      localStorage.setItem("todolite.tags", JSON.stringify(tags));
    } catch {
      /* 浏览器预览兜底，忽略存储失败 */
    }
    if (!invoke) return;
    try {
      await invoke("set_tags", { tags });
    } catch (err) {
      console.error("set_tags failed:", err);
      showToast("标签保存失败", { duration: 3000 });
    }
  }

  function applyTags(list, opts = {}) {
    tags = normalizeTags(list);
    if (activeTag && !tags.includes(activeTag)) activeTag = null;
    renderSettingsTags();
    renderTagRail();
    if (opts.persist) persistTags();
  }

  function addTagFromInput() {
    const tag = normalizeTags([tagInputEl.value])[0];
    if (!tag) {
      tagInputEl.focus();
      return;
    }
    if (tags.includes(tag)) {
      tagInputEl.value = "";
      tagInputEl.focus();
      showToast("标签已存在", { duration: 2000 });
      return;
    }
    if (tags.length >= MAX_TAGS) {
      showToast(`最多支持 ${MAX_TAGS} 个标签`, { duration: 2600 });
      return;
    }
    tagInputEl.value = "";
    applyTags([...tags, tag], { persist: true });
    tagInputEl.focus();
    render();
  }

  function removeTag(tag) {
    let todosChanged = false;
    for (const todo of todos) {
      if (todo.tag === tag) {
        todo.tag = null;
        todosChanged = true;
      }
    }
    if (activeTag === tag) activeTag = null;
    applyTags(tags.filter((item) => item !== tag), { persist: true });
    if (todosChanged) save();
    render();
  }

  function closeTagMenu() {
    if (tagMenuEl.hidden) return;
    tagMenuEl.hidden = true;
    tagMenuEl.classList.remove("open");
    tagMenuTodoId = null;
  }

  function openTagMenu(todo, btn) {
    if (!tags.length) return;
    if (!tagMenuEl.hidden && tagMenuTodoId === todo.id) {
      closeTagMenu();
      return;
    }
    closeTagMenu();
    tagMenuTodoId = todo.id;
    tagMenuEl.innerHTML = "";
    const current = tags.includes(todo.tag) ? todo.tag : null;
    const options = [{ value: null, label: "无标签" }].concat(
      tags.map((tag) => ({ value: tag, label: tag }))
    );
    for (const option of options) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "tag-menu-item" + (option.value === current ? " active" : "");
      item.textContent = option.label;
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(option.value === current));
      item.addEventListener("click", () => {
        ensureToday({ notify: true });
        todo.tag = option.value;
        closeTagMenu();
        commit();
      });
      tagMenuEl.appendChild(item);
    }
    tagMenuEl.hidden = false;
    const rect = btn.getBoundingClientRect();
    const menuWidth = tagMenuEl.offsetWidth;
    const menuHeight = tagMenuEl.offsetHeight;
    let left = rect.right - menuWidth;
    left = Math.max(6, Math.min(left, window.innerWidth - menuWidth - 6));
    let top = rect.bottom + 4;
    if (top + menuHeight > window.innerHeight - 6) {
      top = Math.max(6, rect.top - menuHeight - 4);
    }
    tagMenuEl.style.left = `${left}px`;
    tagMenuEl.style.top = `${top}px`;
    requestAnimationFrame(() => {
      if (!tagMenuEl.hidden) tagMenuEl.classList.add("open");
    });
  }

  /* ---------- 设置浮层 ---------- */
  function openSettingsPanel() {
    if (capsuleMode) return;
    closeTagMenu();
    clearTimeout(settingsPanelHideTimer);
    settingsPanelHideTimer = null;
    settingsPanelEl.hidden = false;
    settingsBtn.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => settingsPanelEl.classList.add("open"));
  }

  function closeSettingsPanel() {
    if (settingsPanelEl.hidden) return;
    settingsBtn.setAttribute("aria-expanded", "false");
    settingsPanelEl.classList.remove("open");
    clearTimeout(settingsPanelHideTimer);
    settingsPanelHideTimer = setTimeout(() => {
      settingsPanelHideTimer = null;
      if (!settingsPanelEl.classList.contains("open")) {
        settingsPanelEl.hidden = true;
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
      (t.id === justAddedId ? " enter" : "") +
      (t.tag ? " tagged" : "");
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
    li.addEventListener("dblclick", (e) => {
      if (e.target.closest("button") || li.querySelector(".edit-input")) return;
      const textEl = li.querySelector(".text");
      if (textEl) startInlineEdit(t, li, textEl);
    });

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

    if (tags.length) {
      const tagBtn = document.createElement("button");
      tagBtn.type = "button";
      tagBtn.className = "act tag";
      tagBtn.title = t.tag ? `分类：${t.tag}` : "设置分类标签";
      tagBtn.setAttribute("aria-label", tagBtn.title);
      tagBtn.innerHTML = ICON_TAG;
      tagBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openTagMenu(t, tagBtn);
      });
      actions.append(repeat, tagBtn, pin, del);
    } else {
      actions.append(repeat, pin, del);
    }
    li.append(check, text, actions);
    return li;
  }

  function startInlineEdit(todo, li, textEl) {
    if (li.querySelector(".edit-input")) return;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "edit-input";
    input.value = todo.text;
    input.placeholder = "填写待办内容…";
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
    for (const cls of ["check", "repeat", "tag", "pin", "del"]) {
      if (active.classList.contains(cls)) {
        return { id: li.dataset.id, selector: `.${cls}` };
      }
    }
    return null;
  }

  function render() {
    closeTagMenu();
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
    const visibleTodos = activeTag
      ? todos.filter((t) => t.tag === activeTag)
      : todos;
    const { daily, single } = logic.groupTodos(visibleTodos);
    // 空白待办（刚点 + 新建）固定排在整个列表最下方；填写内容后按正常规则排序。
    const orderedSingle = single
      .filter((t) => t.text.trim() !== "")
      .concat(single.filter((t) => t.text.trim() === ""));

    dailyListEl.innerHTML = "";
    singleListEl.innerHTML = "";
    const dailyFrag = document.createDocumentFragment();
    for (const t of daily) dailyFrag.appendChild(buildItem(t));
    dailyListEl.appendChild(dailyFrag);
    const singleFrag = document.createDocumentFragment();
    for (const t of orderedSingle) singleFrag.appendChild(buildItem(t));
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

    const doneSingle = todos.filter(
      (t) => !logic.isDaily(t) && t.done
    ).length;
    clearBtn.disabled = doneSingle === 0;

    const visibleEmpty = visibleTodos.length === 0;
    emptyEl.classList.toggle("show", visibleEmpty);
    if (visibleEmpty) {
      if (activeTag) {
        emptyTitleEl.textContent = `「${activeTag}」下暂无待办`;
        emptyHintEl.textContent = "点击左侧「全部」查看全部待办";
      } else {
        emptyTitleEl.textContent = "今天还没有待办";
        emptyHintEl.textContent = "点右上角 + 新建一项，双击填写内容";
      }
    }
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
            duration: 340,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          }
        );
      }
    }
    justToggledId = null;
    renderTagRail();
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
      const trimmed = snapshot.text.trim();
      const shortText =
        trimmed.length > 12 ? `${trimmed.slice(0, 12)}…` : trimmed;
      showToast(trimmed ? `已删除「${shortText}」` : "已删除待办", {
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
    }, 180);
  }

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

  hideBtn.addEventListener("click", async () => {
    closeSettingsPanel();
    if (invoke) {
      try {
        await invoke("hide_window");
      } catch (err) {
        console.error("hide_window failed:", err);
        showToast("隐藏到托盘失败，请重试", { duration: 3000 });
      }
    } else if (getCurrentWindow) {
      getCurrentWindow().close();
    }
  });

  /* ---------- 新建空白待办 / 设置面板交互 ---------- */
  addToggleBtn.addEventListener("click", () => {
    if (capsuleMode) return;
    closeTagMenu();
    closeSettingsPanel();
    ensureToday({ notify: true });
    const item = logic.createTodo("", {
      id: uid(),
      daily: false,
      createdAt: Date.now(),
      tag: activeTag || undefined,
    });
    todos.push(item);
    justAddedId = item.id;
    commit();
  });
  settingsBtn.addEventListener("click", () => {
    if (settingsPanelEl.hidden) openSettingsPanel();
    else closeSettingsPanel();
  });
  tagAddBtnEl.addEventListener("click", addTagFromInput);
  tagRailAddEl.addEventListener("click", () => {
    if (settingsPanelEl.hidden) openSettingsPanel();
    requestAnimationFrame(() => {
      tagInputEl.scrollIntoView({ block: "nearest" });
      tagInputEl.focus({ preventScroll: true });
    });
  });
  tagInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addTagFromInput();
    }
  });
  wrapEl.addEventListener("scroll", closeTagMenu, { passive: true });
  fontFamilyEl.addEventListener("change", () => {
    applyTypography(fontFamilyEl.value, fontSize, { persist: true });
    persistTypography();
  });
  fontSizeRangeEl.addEventListener("input", () => {
    applyTypography(fontFamily, fontSizeRangeEl.value, { persist: true });
  });
  fontSizeRangeEl.addEventListener("change", () => {
    applyTypography(fontFamily, fontSizeRangeEl.value, { persist: true });
    persistTypography();
  });
  opacityRangeEl.addEventListener("input", () => {
    applyOpacity(opacityRangeEl.value, { persist: true });
  });
  opacityRangeEl.addEventListener("change", () => {
    applyOpacity(opacityRangeEl.value, { persist: true });
    // 松开滑块的那一刻立即落盘，不等防抖，避免随后马上退出丢失设置。
    persistOpacity();
  });
  for (const rangeEl of [cardRadiusRangeEl, capsuleRadiusRangeEl]) {
    rangeEl.addEventListener("input", () => {
      applyCornerRadii(cardRadiusRangeEl.value, capsuleRadiusRangeEl.value, {
        persist: true,
      });
    });
    rangeEl.addEventListener("change", () => {
      applyCornerRadii(cardRadiusRangeEl.value, capsuleRadiusRangeEl.value, {
        persist: true,
      });
      persistCornerRadii();
    });
  }
  widthInputEl.addEventListener("change", () => {
    applyWindowSize(widthInputEl.value, heightInputEl.value, { persist: true });
  });
  heightInputEl.addEventListener("change", () => {
    applyWindowSize(widthInputEl.value, heightInputEl.value, { persist: true });
  });
  for (const sizeInput of [widthInputEl, heightInputEl]) {
    sizeInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        sizeInput.blur();
      }
    });
  }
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
    if (!tagMenuEl.hidden) {
      const onTagButton =
        e.target && e.target.closest && e.target.closest(".act.tag");
      if (!tagMenuEl.contains(e.target) && !onTagButton) closeTagMenu();
    }
    if (settingsPanelEl.hidden) return;
    if (settingsPanelEl.contains(e.target) || settingsBtn.contains(e.target)) return;
    closeSettingsPanel();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!tagMenuEl.hidden) {
      closeTagMenu();
      return;
    }
    if (!settingsPanelEl.hidden) closeSettingsPanel();
  });
  collapseBtn.addEventListener("click", async () => {
    closeTagMenu();
    closeSettingsPanel();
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
  capsuleEl.addEventListener("pointerdown", (e) => {
    if (!capsuleMode || e.button !== 0 || !invoke) return;
    capsuleDragStart = { x: e.screenX, y: e.screenY };
    suppressCapsuleClick = false;
    clearTimeout(suppressCapsuleTimer);
  });
  window.addEventListener("pointermove", (e) => {
    if (!capsuleDragStart || !capsuleMode) return;
    const dx = e.screenX - capsuleDragStart.x;
    const dy = e.screenY - capsuleDragStart.y;
    if (dx * dx + dy * dy < 16) return;
    capsuleDragStart = null;
    suppressCapsuleClick = true;
    clearTimeout(suppressCapsuleTimer);
    suppressCapsuleTimer = setTimeout(() => {
      suppressCapsuleClick = false;
    }, 700);
    const win = getCurrentWindow ? getCurrentWindow() : null;
    if (win && typeof win.startDragging === "function") {
      Promise.resolve(win.startDragging()).catch((err) => {
        console.error("startDragging failed:", err);
        suppressCapsuleClick = false;
      });
    } else {
      suppressCapsuleClick = false;
    }
  });
  window.addEventListener("pointerup", () => {
    capsuleDragStart = null;
  });
  window.addEventListener("pointercancel", () => {
    capsuleDragStart = null;
  });
  capsuleEl.addEventListener("click", async (e) => {
    if (suppressCapsuleClick && e.detail > 0) {
      suppressCapsuleClick = false;
      return;
    }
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
    // 胶囊形态下聚焦胶囊本身；卡片形态不抢占输入焦点。
    if (capsuleMode && document.activeElement !== capsuleEl) {
      capsuleEl.focus({ preventScroll: true });
    }
  });
  window.addEventListener("blur", () => {
    // 失焦后窗口会退回桌面底层：收掉浮层，并让输入框/按钮失去焦点，
    // 避免卡片明明不在前台却还留着蓝色聚焦框。
    flushOpacitySave();
    flushFontSave();
    flushRadiusSave();
    closeTagMenu();
    closeSettingsPanel();
    const active = document.activeElement;
    if (active && typeof active.blur === "function") active.blur();
  });
  window.addEventListener("pagehide", () => {
    flushOpacitySave();
    flushFontSave();
    flushRadiusSave();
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

    let storedOpacity = NaN;
    let storedAutostart = null;
    let storedFontFamily = null;
    let storedFontSize = NaN;
    let storedWindowW = NaN;
    let storedWindowH = NaN;
    let storedCardRadius = NaN;
    let storedCapsuleRadius = NaN;
    let storedLegacyRadius = NaN;
    let storedTags = null;
    try {
      storedOpacity = Number(localStorage.getItem("todolite.opacity"));
      storedAutostart = localStorage.getItem("todolite.autostart");
      storedFontFamily = localStorage.getItem("todolite.fontFamily");
      storedFontSize = Number(localStorage.getItem("todolite.fontSize"));
      storedWindowW = Number(localStorage.getItem("todolite.windowWidth"));
      storedWindowH = Number(localStorage.getItem("todolite.windowHeight"));
      storedCardRadius = Number(localStorage.getItem("todolite.cardRadius"));
      storedCapsuleRadius = Number(localStorage.getItem("todolite.capsuleRadius"));
      storedLegacyRadius = Number(localStorage.getItem("todolite.borderRadius"));
      const rawTags = localStorage.getItem("todolite.tags");
      if (rawTags !== null) {
        const parsedTags = JSON.parse(rawTags);
        if (Array.isArray(parsedTags)) storedTags = normalizeTags(parsedTags);
      }
    } catch {
      /* 浏览器预览兜底，忽略存储读取失败 */
    }
    const hasStoredOpacity =
      Number.isFinite(storedOpacity) && storedOpacity >= 45 && storedOpacity <= 100;
    const validStoredFontFamily = FONT_STACKS[storedFontFamily]
      ? storedFontFamily
      : null;
    const hasStoredFontSize =
      Number.isFinite(storedFontSize) &&
      storedFontSize >= MIN_FONT_SIZE &&
      storedFontSize <= MAX_FONT_SIZE;
    const hasStoredWindowW =
      Number.isFinite(storedWindowW) &&
      storedWindowW >= MIN_WINDOW_W &&
      storedWindowW <= MAX_WINDOW_W;
    const hasStoredWindowH =
      Number.isFinite(storedWindowH) &&
      storedWindowH >= MIN_WINDOW_H &&
      storedWindowH <= MAX_WINDOW_H;
    const hasStoredCardRadius =
      Number.isFinite(storedCardRadius) &&
      storedCardRadius >= MIN_RADIUS &&
      storedCardRadius <= MAX_RADIUS;
    const hasStoredCapsuleRadius =
      Number.isFinite(storedCapsuleRadius) &&
      storedCapsuleRadius >= MIN_RADIUS &&
      storedCapsuleRadius <= MAX_RADIUS;
    const hasStoredLegacyRadius =
      Number.isFinite(storedLegacyRadius) &&
      storedLegacyRadius >= MIN_RADIUS &&
      storedLegacyRadius <= MAX_RADIUS;
    const fallbackStoredCardRadius = hasStoredCardRadius
      ? storedCardRadius
      : hasStoredLegacyRadius
        ? storedLegacyRadius
        : DEFAULT_CARD_RADIUS;
    const fallbackStoredCapsuleRadius = hasStoredCapsuleRadius
      ? storedCapsuleRadius
      : hasStoredLegacyRadius
        ? storedLegacyRadius
        : DEFAULT_CAPSULE_RADIUS;

    let uiState = {
      collapsed: false,
      opacity: hasStoredOpacity ? storedOpacity / 100 : 1,
      opacitySaved: false,
      autostart: storedAutostart !== "false",
      fontFamily: validStoredFontFamily || "system",
      fontSize: hasStoredFontSize ? storedFontSize : DEFAULT_FONT_SIZE,
      windowWidth: hasStoredWindowW ? storedWindowW : DEFAULT_WINDOW_W,
      windowHeight: hasStoredWindowH ? storedWindowH : DEFAULT_WINDOW_H,
      cardRadius: fallbackStoredCardRadius,
      capsuleRadius: fallbackStoredCapsuleRadius,
      tags: storedTags !== null ? storedTags : DEFAULT_TAGS.slice(),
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

    const useStoredPrefs = !invoke || uiState.opacitySaved === false;
    const startFontFamily =
      useStoredPrefs && validStoredFontFamily
        ? validStoredFontFamily
        : FONT_STACKS[uiState.fontFamily]
          ? uiState.fontFamily
          : "system";
    const uiFontSize = Number(uiState.fontSize);
    const startFontSize =
      useStoredPrefs && hasStoredFontSize
        ? storedFontSize
        : Number.isFinite(uiFontSize)
          ? uiFontSize
          : DEFAULT_FONT_SIZE;
    applyTypography(startFontFamily, startFontSize);
    if (
      invoke &&
      !uiState.opacitySaved &&
      (validStoredFontFamily || hasStoredFontSize)
    ) {
      persistTypography();
    }

    const uiWindowW = Number(uiState.windowWidth);
    const uiWindowH = Number(uiState.windowHeight);
    const startWindowW =
      useStoredPrefs && hasStoredWindowW
        ? storedWindowW
        : Number.isFinite(uiWindowW)
          ? uiWindowW
          : DEFAULT_WINDOW_W;
    const startWindowH =
      useStoredPrefs && hasStoredWindowH
        ? storedWindowH
        : Number.isFinite(uiWindowH)
          ? uiWindowH
          : DEFAULT_WINDOW_H;
    applyWindowSize(startWindowW, startWindowH);
    if (
      invoke &&
      !uiState.opacitySaved &&
      (hasStoredWindowW || hasStoredWindowH)
    ) {
      applyWindowSize(startWindowW, startWindowH, { persist: true });
    }

    const uiCardRadius = Number(uiState.cardRadius);
    const uiCapsuleRadius = Number(uiState.capsuleRadius);
    const startCardRadius =
      useStoredPrefs && (hasStoredCardRadius || hasStoredLegacyRadius)
        ? fallbackStoredCardRadius
        : Number.isFinite(uiCardRadius)
          ? uiCardRadius
          : DEFAULT_CARD_RADIUS;
    const startCapsuleRadius =
      useStoredPrefs && (hasStoredCapsuleRadius || hasStoredLegacyRadius)
        ? fallbackStoredCapsuleRadius
        : Number.isFinite(uiCapsuleRadius)
          ? uiCapsuleRadius
          : DEFAULT_CAPSULE_RADIUS;
    applyCornerRadii(startCardRadius, startCapsuleRadius);
    if (
      invoke &&
      !uiState.opacitySaved &&
      (hasStoredCardRadius || hasStoredCapsuleRadius || hasStoredLegacyRadius)
    ) {
      persistCornerRadii();
    }

    const uiTags = Array.isArray(uiState.tags)
      ? normalizeTags(uiState.tags)
      : DEFAULT_TAGS.slice();
    const startTags = useStoredPrefs && storedTags !== null ? storedTags : uiTags;
    applyTags(startTags);
    if (invoke && !uiState.opacitySaved && storedTags !== null) {
      persistTags();
    }

    autostartToggle.checked = uiState.autostart !== false;
    if (uiState.collapsed || window.innerWidth <= 240) applyMode(true);

    const dailyNeedsReset = todos.some(
      (t) => logic.isDaily(t) && t.done && t.doneOn !== todayKey
    );
    const changed = logic.normalizeTodos(todos, todayKey);
    if (changed && !persistenceBlocked) save();

    render();
    document.body.classList.add("ready");

    let hotkeyOk = true;
    if (invoke) {
      try {
        const info = await invoke("runtime_info");
        hotkeyOk = !!(info && info.hotkey);
      } catch (err) {
        console.error("runtime_info failed:", err);
      }
      if (!hotkeyOk) hideBtn.title = "隐藏到托盘";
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
