(() => {
  const tauri = window.__TAURI__;
  const invoke = tauri?.core?.invoke;
  const getCurrentWindow = tauri?.window?.getCurrentWindow;
  const STORAGE_KEY = "todolite.todos";

  const $ = (s) => document.querySelector(s);
  const listEl = $("#list");
  const wrapEl = $(".list-wrap");
  const formEl = $("#add-form");
  const inputEl = $("#add-input");
  const emptyEl = $("#empty");
  const countEl = $("#count");
  const dateEl = $("#date");
  const clearBtn = $("#clear-done");
  const closeBtn = $("#close-btn");

  const ICON_CHECK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const ICON_PIN =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
  const ICON_TRASH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6M14 11v6"/></svg>';

  let todos = [];
  let justAddedId = null;

  const uid = () =>
    Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---------- 持久化 ---------- */
  async function load() {
    if (invoke) {
      try {
        return (await invoke("load_todos")) || [];
      } catch (err) {
        console.error("load_todos failed:", err);
        return [];
      }
    }
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    } catch {
      return [];
    }
  }

  async function save() {
    if (invoke) {
      try {
        await invoke("save_todos", { todos });
      } catch (err) {
        console.error("save_todos failed:", err);
      }
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
    }
  }

  /* ---------- 排序：未完成 > 已置顶 > 最新 ---------- */
  function sortTodos() {
    todos.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.createdAt - a.createdAt;
    });
  }

  /* ---------- 渲染 ---------- */
  function buildItem(t) {
    const li = document.createElement("li");
    li.className =
      "item" +
      (t.done ? " done" : "") +
      (t.pinned ? " pinned" : "") +
      (t.id === justAddedId ? " enter" : "");
    li.dataset.id = t.id;

    const check = document.createElement("button");
    check.className = "check";
    check.title = t.done ? "标记为未完成" : "标记为完成";
    check.innerHTML = ICON_CHECK;
    check.addEventListener("click", () => {
      t.done = !t.done;
      commit();
    });

    const text = document.createElement("span");
    text.className = "text";
    text.textContent = t.text;

    const actions = document.createElement("div");
    actions.className = "actions";

    const pin = document.createElement("button");
    pin.className = "act pin";
    pin.title = t.pinned ? "取消置顶" : "置顶";
    pin.innerHTML = ICON_PIN;
    pin.addEventListener("click", () => {
      t.pinned = !t.pinned;
      commit();
    });

    const del = document.createElement("button");
    del.className = "act del";
    del.title = "删除";
    del.innerHTML = ICON_TRASH;
    del.addEventListener("click", () => removeItem(t.id, li));

    actions.append(pin, del);
    li.append(check, text, actions);
    return li;
  }

  function render() {
    sortTodos();
    const scrollTop = wrapEl.scrollTop;

    listEl.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (const t of todos) frag.appendChild(buildItem(t));
    listEl.appendChild(frag);
    wrapEl.scrollTop = scrollTop;

    const done = todos.filter((t) => t.done).length;
    countEl.textContent = `剩余 ${todos.length - done} 项`;
    clearBtn.style.visibility = done > 0 ? "visible" : "hidden";
    emptyEl.classList.toggle("show", todos.length === 0);
    justAddedId = null;
  }

  function commit() {
    render();
    save();
  }

  /* ---------- 操作 ---------- */
  function removeItem(id, li) {
    li.classList.add("leaving");
    setTimeout(() => {
      todos = todos.filter((t) => t.id !== id);
      commit();
    }, 170);
  }

  formEl.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = inputEl.value.trim();
    if (!text) {
      inputEl.focus();
      return;
    }
    const item = {
      id: uid(),
      text,
      done: false,
      pinned: false,
      createdAt: Date.now(),
    };
    todos.push(item);
    justAddedId = item.id;
    inputEl.value = "";
    commit();
    wrapEl.scrollTop = 0;
    inputEl.focus();
  });

  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      inputEl.value = "";
      inputEl.blur();
    }
  });

  clearBtn.addEventListener("click", () => {
    todos = todos.filter((t) => !t.done);
    commit();
  });

  closeBtn.addEventListener("click", () => {
    if (getCurrentWindow) getCurrentWindow().close();
  });

  /* ---------- 启动 ---------- */
  async function init() {
    const d = new Date();
    dateEl.textContent = `${d.getMonth() + 1}月${d.getDate()}日 周${
      "日一二三四五六"[d.getDay()]
    }`;
    todos = await load();
    render();
    document.body.classList.add("ready");
    inputEl.focus();
  }

  init();
})();
