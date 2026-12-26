(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.TodoLogic = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const pad = (n) => String(n).padStart(2, "0");

  /** Local calendar day key, e.g. "2026-12-23". Never UTC: a day starts at local midnight. */
  function dateKey(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function formatDateLabel(date) {
    return `${date.getMonth() + 1}月${date.getDate()}日 周${
      "日一二三四五六"[date.getDay()]
    }`;
  }

  function exportStamp(date) {
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(
      date.getDate()
    )}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  }

  function isDaily(todo) {
    return todo.repeat === "daily";
  }

  /**
   * Bring every todo in line with the current day.
   *
   * - Daily tasks: done === (doneOn is today). A daily task completed on an
   *   earlier day is pending again; a task already done today keeps its state.
   * - One-off tasks: `done` is permanent until cleared; any stray doneOn is dropped.
   *
   * Mutates in place and returns true when something changed (so callers know
   * they should persist the normalized list).
   */
  function normalizeTodos(todos, todayKey) {
    let changed = false;
    for (const todo of todos) {
      if (isDaily(todo)) {
        const doneToday = todo.doneOn === todayKey;
        if (todo.done !== doneToday || (todo.doneOn !== todayKey && todo.doneOn != null)) {
          changed = true;
        }
        todo.done = doneToday;
        todo.doneOn = doneToday ? todayKey : null;
      } else if (todo.doneOn != null) {
        todo.doneOn = null;
        changed = true;
      }
    }
    return changed;
  }

  /** Toggle a todo for today. Daily tasks only remember the day they were last completed. */
  function toggleTodo(todo, todayKey) {
    if (isDaily(todo)) {
      // Derive "done today" from the recorded day rather than the raw flag, so a
      // stale done=true from yesterday can never be toggled into a false "done".
      const doneToday = todo.doneOn === todayKey;
      todo.done = !doneToday;
      todo.doneOn = todo.done ? todayKey : null;
    } else {
      todo.done = !todo.done;
      todo.doneOn = null;
    }
  }

  function cleanTag(value) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return Array.from(trimmed).slice(0, 8).join("");
  }

  /** A brand-new todo object in the persisted shape. */
  function createTodo(text, options) {
    const opts = options || {};
    const daily = !!opts.daily;
    return {
      id: opts.id,
      text,
      done: false,
      pinned: false,
      createdAt: opts.createdAt,
      repeat: daily ? "daily" : null,
      doneOn: null,
      tag: cleanTag(opts.tag),
    };
  }

  /** Unfinished first → pinned first → newest first. */
  function compareTodos(a, b) {
    if (!!a.done !== !!b.done) return a.done ? 1 : -1;
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  }

  function sortTodos(todos) {
    return todos.slice().sort(compareTodos);
  }

  /** Split into the two display groups, each sorted. */
  function groupTodos(todos) {
    const daily = [];
    const single = [];
    for (const todo of todos) {
      (isDaily(todo) ? daily : single).push(todo);
    }
    return { daily: sortTodos(daily), single: sortTodos(single) };
  }

  /** "清除已完成" only removes completed one-off tasks; daily tasks always stay. */
  function clearCompleted(todos) {
    return todos.filter((todo) => isDaily(todo) || !todo.done);
  }

  /**
   * Merge imported backup items into the current list without overwriting
   * existing entries that share the same id.
   */
  function mergeImportedTodos(existing, incoming) {
    const merged = existing.slice();
    const seen = new Set(existing.map((t) => t.id));
    let added = 0;
    let skipped = 0;
    if (!Array.isArray(incoming)) {
      return { merged, added, skipped };
    }
    for (const raw of incoming) {
      if (
        !raw ||
        typeof raw !== "object" ||
        typeof raw.id !== "string" ||
        !raw.id.trim() ||
        typeof raw.text !== "string"
      ) {
        skipped += 1;
        continue;
      }
      const text = raw.text.trim().slice(0, 120);
      if (!text || seen.has(raw.id)) {
        skipped += 1;
        continue;
      }
      seen.add(raw.id);
      merged.push({
        id: raw.id,
        text,
        done: !!raw.done,
        pinned: !!raw.pinned,
        createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
        repeat: raw.repeat === "daily" ? "daily" : null,
        doneOn: typeof raw.doneOn === "string" ? raw.doneOn : null,
        tag: cleanTag(raw.tag),
      });
      added += 1;
    }
    return { merged, added, skipped };
  }

  return {
    dateKey,
    formatDateLabel,
    exportStamp,
    isDaily,
    normalizeTodos,
    toggleTodo,
    createTodo,
    compareTodos,
    sortTodos,
    groupTodos,
    clearCompleted,
    mergeImportedTodos,
  };
});
