const { test } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../src/logic.js");

const DAY1 = "2026-12-23";
const DAY2 = "2026-12-24";

function daily(overrides) {
  return {
    id: "d",
    text: "喝水",
    done: false,
    pinned: false,
    createdAt: 1000,
    repeat: "daily",
    doneOn: null,
    ...overrides,
  };
}

function single(overrides) {
  return {
    id: "s",
    text: "交周报",
    done: false,
    pinned: false,
    createdAt: 1000,
    repeat: null,
    doneOn: null,
    ...overrides,
  };
}

test("dateKey uses the local calendar day and pads month/day", () => {
  assert.equal(L.dateKey(new Date(2026, 0, 5, 0, 0, 0)), "2026-01-05");
  assert.equal(L.dateKey(new Date(2026, 11, 31, 23, 59, 59)), "2026-12-31");
});

test("a local midnight flips the day key", () => {
  const before = new Date(2026, 11, 23, 23, 59, 59);
  const after = new Date(2026, 11, 24, 0, 0, 1);
  assert.equal(L.dateKey(before), DAY1);
  assert.equal(L.dateKey(after), DAY2);
});

test("formatDateLabel and exportStamp are readable", () => {
  const d = new Date(2026, 11, 23, 9, 5);
  assert.equal(L.formatDateLabel(d), "12月23日 周三");
  assert.equal(L.exportStamp(d), "20261223-0905");
});

test("the headline rule: completed daily task resets on the next day", () => {
  const task = daily({ done: true, doneOn: DAY1 });

  // Same day: still completed.
  assert.equal(L.normalizeTodos([task], DAY1), false);
  assert.equal(task.done, true);
  assert.equal(task.doneOn, DAY1);

  // Next day: pending again.
  assert.equal(L.normalizeTodos([task], DAY2), true);
  assert.equal(task.done, false);
  assert.equal(task.doneOn, null);

  // And it can be completed again on day 2, then resets again on day 3.
  L.toggleTodo(task, DAY2);
  assert.equal(task.done, true);
  assert.equal(task.doneOn, DAY2);
  assert.equal(L.normalizeTodos([task], "2026-12-25"), true);
  assert.equal(task.done, false);
});

test("unfinished daily tasks stay pending across days", () => {
  const task = daily();
  assert.equal(L.normalizeTodos([task], DAY2), false);
  assert.equal(task.done, false);
  assert.equal(task.doneOn, null);
});

test("a daily task seeded as done yesterday is reset and reported as changed", () => {
  const task = daily({ done: true, doneOn: "2026-12-22" });
  assert.equal(L.normalizeTodos([task], DAY1), true);
  assert.equal(task.done, false);
  assert.equal(task.doneOn, null);
});

test("inconsistent daily state is repaired", () => {
  // done=true but no day recorded -> cannot prove it was today
  const a = daily({ done: true, doneOn: null });
  // done=false but recorded as today -> done today
  const b = daily({ id: "b", done: false, doneOn: DAY1 });
  // undone daily with a stale doneOn -> clear the stale marker
  const c = daily({ id: "c", done: false, doneOn: "2026-12-22" });

  assert.equal(L.normalizeTodos([a, b, c], DAY1), true);
  assert.deepEqual([a.done, a.doneOn], [false, null]);
  assert.deepEqual([b.done, b.doneOn], [true, DAY1]);
  assert.deepEqual([c.done, c.doneOn], [false, null]);
});

test("normalizeTodos is idempotent", () => {
  const list = [
    daily({ id: "a", done: true, doneOn: DAY1 }),
    daily({ id: "b", done: true, doneOn: DAY2 }),
    single({ id: "c", done: true }),
  ];
  assert.equal(L.normalizeTodos(list, DAY1), true);
  assert.equal(L.normalizeTodos(list, DAY1), false);
  assert.equal(L.normalizeTodos(list, DAY1), false);
});

test("one-off tasks keep their completed state across days", () => {
  const task = single({ done: true });
  assert.equal(L.normalizeTodos([task], DAY1), false);
  assert.equal(task.done, true);
  assert.equal(L.normalizeTodos([task], DAY2), false);
  assert.equal(task.done, true);
});

test("legacy one-off data without repeat/doneOn loads as a one-off", () => {
  const legacy = { id: "x", text: "旧数据", done: true, pinned: false, createdAt: 1 };
  assert.equal(L.isDaily(legacy), false);
  const list = [legacy];
  assert.equal(L.normalizeTodos(list, DAY2), false);
  assert.equal(legacy.done, true);
  assert.deepEqual(L.groupTodos(list), { daily: [], single: [legacy] });
});

test("toggleTodo marks daily tasks with today's key and clears it when undone", () => {
  const task = daily();
  L.toggleTodo(task, DAY1);
  assert.equal(task.done, true);
  assert.equal(task.doneOn, DAY1);
  L.toggleTodo(task, DAY1);
  assert.equal(task.done, false);
  assert.equal(task.doneOn, null);
});

test("toggleTodo treats a daily task finished on an earlier day as pending today", () => {
  const task = daily({ done: true, doneOn: "2026-12-22" });
  L.toggleTodo(task, DAY1);
  assert.equal(task.done, true);
  assert.equal(task.doneOn, DAY1);
  L.toggleTodo(task, DAY1);
  assert.equal(task.done, false);
  assert.equal(task.doneOn, null);
});

test("toggleTodo on a one-off never records doneOn", () => {
  const task = single();
  L.toggleTodo(task, DAY1);
  assert.equal(task.done, true);
  assert.equal(task.doneOn, null);
  L.toggleTodo(task, DAY1);
  assert.equal(task.done, false);
  assert.equal(task.doneOn, null);
});

test("createTodo builds the persisted shape for both kinds", () => {
  assert.deepEqual(
    L.createTodo("喝水", { id: "a", daily: true, createdAt: 5 }),
    {
      id: "a",
      text: "喝水",
      done: false,
      pinned: false,
      createdAt: 5,
      repeat: "daily",
      doneOn: null,
      tag: null,
    }
  );
  const once = L.createTodo("交周报", { id: "b", daily: false, createdAt: 6 });
  assert.equal(once.repeat, null);
  assert.equal(once.doneOn, null);
});

test("sorting: unfinished first, then pinned, then newest", () => {
  const a = single({ id: "old", createdAt: 1 });
  const b = single({ id: "new", createdAt: 3 });
  const c = single({ id: "mid", createdAt: 2 });
  const pinned = single({ id: "pinned", createdAt: 0, pinned: true });
  const done = single({ id: "done", createdAt: 9, done: true });
  const donePinned = single({ id: "donePinned", createdAt: 10, pinned: true, done: true });

  const ids = L.sortTodos([a, b, c, pinned, done, donePinned]).map((t) => t.id);
  assert.deepEqual(ids, ["pinned", "new", "mid", "old", "donePinned", "done"]);
});

test("groupTodos splits daily and one-off tasks and sorts each group", () => {
  const list = [
    single({ id: "sOld", createdAt: 1 }),
    daily({ id: "dOld", createdAt: 1 }),
    daily({ id: "dNew", createdAt: 9 }),
    single({ id: "sNew", createdAt: 9 }),
    daily({ id: "dDone", createdAt: 5, done: true, doneOn: DAY1 }),
  ];
  const grouped = L.groupTodos(list);
  assert.deepEqual(grouped.daily.map((t) => t.id), ["dNew", "dOld", "dDone"]);
  assert.deepEqual(grouped.single.map((t) => t.id), ["sNew", "sOld"]);
  // Input array is not mutated.
  assert.equal(list[0].id, "sOld");
});

test("clearCompleted removes only completed one-off tasks", () => {
  const list = [
    daily({ id: "dailyDone", done: true, doneOn: DAY1 }),
    daily({ id: "dailyOpen" }),
    single({ id: "singleDone", done: true }),
    single({ id: "singleOpen" }),
  ];
  const kept = L.clearCompleted(list).map((t) => t.id);
  assert.deepEqual(kept, ["dailyDone", "dailyOpen", "singleOpen"]);
});

test("a two-day scenario: daily list returns while one-off completion persists", () => {
  const water = L.createTodo("喝水", { id: "w", daily: true, createdAt: 1 });
  const walk = L.createTodo("散步", { id: "k", daily: true, createdAt: 2 });
  const report = L.createTodo("交周报", { id: "r", daily: false, createdAt: 3 });
  const todos = [water, walk, report];

  // Day 1: finish water and the report.
  L.toggleTodo(water, DAY1);
  L.toggleTodo(report, DAY1);
  L.normalizeTodos(todos, DAY1);
  assert.equal(water.done, true);
  assert.equal(walk.done, false);
  assert.equal(report.done, true);

  // Day 2 begins: water is pending again, walk stays pending, report stays done.
  assert.equal(L.normalizeTodos(todos, DAY2), true);
  assert.equal(water.done, false);
  assert.equal(water.doneOn, null);
  assert.equal(walk.done, false);
  assert.equal(report.done, true);
  const { daily, single: once } = L.groupTodos(todos);
  assert.equal(daily.filter((t) => !t.done).length, 2);
  assert.equal(once.filter((t) => !t.done).length, 0);

  // Clearing finished one-offs must not touch the daily tasks.
  assert.deepEqual(L.clearCompleted(todos).map((t) => t.id), ["w", "k"]);
});

test("mergeImportedTodos adds valid new items and skips duplicates or invalid rows", () => {
  const existing = [daily({ id: "a", text: "喝水" })];
  const incoming = [
    { id: "a", text: "重复项" },
    { id: "b", text: "  新单次任务  ", done: true, pinned: 1, createdAt: 10 },
    { id: "c", text: "每天散步", repeat: "daily", done: true, doneOn: DAY1 },
    { id: "b", text: "导入文件内部重复" },
    { id: "", text: "无 id" },
    { id: "d", text: "   " },
    null,
  ];
  const { merged, added, skipped } = L.mergeImportedTodos(existing, incoming);
  assert.equal(added, 2);
  assert.equal(skipped, 5);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].text, "喝水");
  assert.deepEqual(merged[1], {
    id: "b",
    text: "新单次任务",
    done: true,
    pinned: true,
    createdAt: 10,
    repeat: null,
    doneOn: null,
    tag: null,
  });
  assert.equal(merged[2].repeat, "daily");
  assert.equal(merged[2].doneOn, DAY1);
  // Original array must not be mutated.
  assert.equal(existing.length, 1);
});

test("todo tags are cleaned on creation and preserved on import", () => {
  const created = L.createTodo("读书", {
    id: "t1",
    daily: false,
    createdAt: 1,
    tag: "  学习  ",
  });
  assert.equal(created.tag, "学习");
  const noTag = L.createTodo("散步", { id: "t2", daily: false, createdAt: 2 });
  assert.equal(noTag.tag, null);
  const { merged } = L.mergeImportedTodos([], [
    { id: "t3", text: "背书", tag: " 日常 " },
  ]);
  assert.equal(merged[0].tag, "日常");
});
