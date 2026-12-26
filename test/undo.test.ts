/** «Отмена» под полем возвращает записи такими, какими они были до действия */
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import type { Rule } from "../src/core/schedule";
import type { Data, Task } from "../src/core/types";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "localhost" });
vi.stubGlobal("BroadcastChannel", undefined);

let store: typeof import("../src/core/store");
let act: typeof import("../src/core/actions");
let days: typeof import("../src/core/day");
let sch: typeof import("../src/core/schedule");
const [A, B, G, N, C, K] = ["a", "b", "c", "d", "e", "f"].map((x) => x.repeat(32));
const weekly: Rule = { type: "weekly", days: [5], times: ["10:00"], carry: true };
const once: Rule = { type: "once", date: "2026-12-25", allDay: true, carry: true };

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-25T11:00Z"), toFake: ["Date"] });
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  [store, act, days, sch] = [await import("../src/core/store"), await import("../src/core/actions"), await import("../src/core/day"), await import("../src/core/schedule")];
  await store.start();
  const task = (title: string, rule: Rule, more: Partial<Task> = {}): Data => ({ k: "task", title, rule, est: null, created: Date.parse("2026-11-01T06:00Z"), ...more });
  await store.write([
    [A, task("Полить цветы", weekly, { moved: { "2026-12-18 10:00": "2026-12-26" } })], [B, task("Врач", once, { goal: G, cat: C, block: K })],
    [G, { k: "goal", title: "Бег", year: 2026, created: 1 }], [N, { k: "note", text: "x", created: 1 }], [C, { k: "cat", name: "Дом", color: "#123456", created: 1 }], [K, { k: "block", name: "Личное", created: 1 }],
    [store.newId(), { k: "mark", task: A, slot: "2026-12-11 10:00", at: Date.parse("2026-12-11T12:00Z") }],
    [store.newId(), { k: "snooze", task: A, slot: "2026-12-25 10:00", until: Date.parse("2026-12-25T15:00Z") }],
  ]);
});
const s = () => store.getSnapshot();
const a = () => s().tasks.find((x) => x.id === A)!;
const b = () => s().tasks.find((x) => x.id === B)!;
/** Всё, что видит человек, без порядка записей */
const look = () => JSON.stringify([s().tasks, [...s().marks].map(([k, v]) => [k, [...v].sort()]).sort(), [...s().snoozes].sort(), s().goals, s().notes, s().cats, s().blocks], (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort()) : v));
const slot = "2026-12-25 10:00";

const ACTIONS: Record<string, () => unknown> = {
  "добавить": () => act.addTask("Новое", once),
  "отметить": () => act.toggle({ task: a(), slot }),
  "снять отметку": () => act.toggle({ task: a(), slot: "2026-12-11 10:00" }),
  "удалить один раз": () => act.removeOne({ task: a(), slot }),
  "удалить этот и будущие": () => act.removeNext({ task: a(), slot }),
  "удалить совсем": () => act.removeTask(a()),
  "перенести раз": () => act.moveSlot(a(), slot, sch.parseDate("2026-12-26")!),
  "вернуть раз": () => act.moveSlot(a(), "2026-12-18 10:00", sch.parseDate("2026-12-25")!),
  "сменить дату": () => act.schedule(b(), { ...once, date: "2026-12-30" }),
  "сменить повтор": () => act.setRepeat({ task: a(), slot }, "monthly"),
  "сделать событием": () => act.setEvent(b(), true),
  "поставить звезду": () => act.editTask(b(), { star: true }),
  "отложить": () => act.snooze({ task: a(), slot }, 60),
  "не напоминать": () => act.unsnooze({ task: a(), slot }),
  "переставить": () => act.moveTask([a(), b()], A, 1),
  "переложить": () => act.place(b(), { block: undefined }),
  "удалить цель": () => act.removeGoal(s().goals[0]),
  "цель в фокус": () => act.focusGoal(G, true),
  "цель достигнута": () => act.reachGoal(G),
  "удалить заметку": () => act.removeNote(s().notes[0]),
  "удалить категорию": () => act.removeCategory(C),
  "удалить блок": () => act.removeBlock(K),
};
for (const [name, run] of Object.entries(ACTIONS)) it(`отмена: ${name}`, async () => {
  const was = look();
  await run();
  expect(look()).not.toBe(was);
  expect(s().notice!.text).toBeTruthy();
  s().notice!.undo!();
  await vi.waitFor(() => expect(look()).toBe(was));
  expect(s().notice).toBeNull();
});

it("дату набирают по цифре — отмена возвращает ту, что была до правки; позже — уже отдельная правка", async () => {
  await act.schedule(b(), { ...once, date: "2026-12-02" });
  await act.schedule(b(), { ...once, date: "2026-12-28" });
  vi.setSystemTime(Date.now() + 10_000);
  await act.schedule(b(), { ...once, date: "2026-12-30" });
  s().notice!.undo!();
  expect(b().rule.date).toBe("2026-12-28");
  await act.schedule(b(), { ...once, date: "2026-12-03" });
  await act.schedule(b(), { ...once, date: "2026-12-31" });
  s().notice!.undo!();
  expect(b().rule.date).toBe("2026-12-28");
});

it("о каждой букве названия не сообщаем; удалённое дело поздняя правка не воскрешает", async () => {
  const old = b();
  await act.editTask(old, { title: "Врач!" });
  expect(s().notice).toBeNull();
  await act.removeTask(b());
  await act.editTask(old, { end: "12:00" });
  expect(b()).toBeUndefined();
  expect(s().notice?.undo).toBeTruthy();
});

it("удалили этот раз и будущие — перенесённый будущий тоже уходит", async () => {
  await act.moveSlot(a(), slot, sch.parseDate("2026-12-27")!);
  await act.removeNext({ task: a(), slot: "2026-12-18 10:00" });
  const v = days.buildDay(s().tasks, s().marks, sch.parseDate("2026-12-27")!, act.nowParts().day, act.TZ);
  expect([...v.allDay, ...v.timed].filter((l) => l.task.id === A)).toEqual([]);
});

it("ежемесячное на два числа: удалённый или отмеченный сегодняшний раз не прячет прошлый неотмеченный", async () => {
  const M = "9".repeat(32);
  const rule: Rule = { type: "monthly", days: [5, 25], allDay: true, carry: true };
  const open = () => { const v = days.buildDay(s().tasks, s().marks, act.nowParts().day, act.nowParts().day, act.TZ); return v.allDay.filter((l) => l.task.id === M).map((l) => l.slot); };
  await store.write([[M, { k: "task", title: "Счёт", rule, est: null, created: Date.parse("2026-12-01T06:00Z") }]]);
  expect(open().sort()).toEqual(["2026-12-05", "2026-12-25"]);
  await act.removeOne({ task: s().tasks.find((x) => x.id === M)!, slot: "2026-12-25" });
  expect(open()).toEqual(["2026-12-05"]);
  s().notice!.undo!();
  await act.toggle({ task: s().tasks.find((x) => x.id === M)!, slot: "2026-12-25" });
  expect(open()).toEqual(["2026-12-05"]);
});
