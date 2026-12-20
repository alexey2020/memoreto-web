/** Событие: отмечать нечего, стоит на своём дне, напоминает о себе */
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
let wake: typeof import("../src/core/wake");
let goals: typeof import("../src/core/goals");
const A = "a".repeat(32), B = "b".repeat(32), G = "c".repeat(32);

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-14T11:00Z"), toFake: ["Date"] }); // понедельник
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.resetModules();
  [store, act, days, sch, wake, goals] = [await import("../src/core/store"), await import("../src/core/actions"), await import("../src/core/day"), await import("../src/core/schedule"), await import("../src/core/wake"), await import("../src/core/goals")];
  await store.start();
});
const put = (id: string, rule: Rule, more: Partial<Task> = {}) =>
  store.write([[id, { k: "task", title: id === A ? "Аня" : "Дело", rule, est: null, created: Date.parse("2026-11-01T06:00Z"), event: true, ...more } as Data]]);
const task = (id = A) => store.getSnapshot().tasks.find((x) => x.id === id)!;
const on = (day: string) => {
  const s = store.getSnapshot();
  return Object.entries(days.buildDay(s.tasks, s.marks, sch.parseDate(day)!, act.nowParts().day, act.TZ)).flatMap(([k, ls]) => (ls as import("../src/core/day").Line[]).map((l) => `${k} ${l.task.title}${l.min === null ? "" : ` ${sch.fmtMinutes(l.min)}`}${l.done || l.since !== undefined ? " !" : ""}`));
};
const mark = (slot: string, off?: boolean) => store.write([[store.newId(), { k: "mark", task: A, slot, at: Date.now(), ...(off && { off }) }]]);
const plan = () => { const s = store.getSnapshot(); return { tasks: s.tasks, marks: s.marks, snoozes: s.snoozes, tz: act.TZ, morning: 540 }; };
const ring = (day: string, h: number) => wake.due(plan(), sch.localToUtc(sch.parseDate(day)!, h * 60 - 1, act.TZ), sch.localToUtc(sch.parseDate(day)!, h * 60, act.TZ)).map((a) => `${a.title} | ${a.body}`);

it("стоит только на своём дне: не переносится, не просрочено и после отметки на другом устройстве остаётся", async () => {
  await put(A, { type: "once", date: "2026-12-10", allDay: true, carry: true });
  await mark("1");
  expect([on("2026-12-10"), on("2026-12-14"), on("2026-12-11")]).toEqual([["events Аня"], [], []]);
});
it("повторяется; без времени раньше, чем со временем; удалённый раз не виден", async () => {
  await put(A, { type: "weekly", days: [3], allDay: true, carry: true });
  await put(B, { type: "once", date: "2026-12-16", times: ["19:00", "08:00"] });
  expect(on("2026-12-16")).toEqual(["events Аня", "events Дело 08:00", "events Дело 19:00"]);
  expect(on("2026-12-17")).toEqual([]);
  expect(on("2026-12-09")).toEqual(["events Аня"]);
  await act.removeOne({ task: task(), slot: "2026-12-23" });
  expect([on("2026-12-23"), on("2026-12-30")]).toEqual([[], ["events Аня"]]);
  await act.removeNext({ task: task(), slot: "2026-12-30" });
  expect([on("2026-12-16").length, on("2026-12-30"), on("2027-01-06")]).toEqual([3, [], []]);
});
it("день рождения виден каждый год и в календаре — раньше дел", async () => {
  await put(B, { type: "once", date: "2027-03-14", times: ["10:00"] }, { event: undefined });
  await put(A, { type: "yearly", date: "2027-03-14", allDay: true });
  expect([on("2027-03-14"), on("2028-03-14")]).toEqual([["events Аня", "timed Дело 10:00"], ["events Аня"]]);
  const s = store.getSnapshot();
  const from = sch.parseDate("2027-03-01")!;
  expect(days.planned(s.tasks, s.marks, from, from + 30, act.nowParts().day, act.TZ).map((x) => [sch.fmtDay(x.day), x.lines.map((l) => l.line.task.title)])).toEqual([["2027-03-14", ["Аня", "Дело"]]]);
});
it("туда и обратно: настройки дела возвращаются", async () => {
  await put(A, { type: "once", date: "2026-12-16", times: ["15:00"], carry: true }, { event: undefined, est: 30, nag: true, goal: G });
  const was = task();
  await act.setEvent(task(), true);
  expect([on("2026-12-16"), days.isEvent(task())]).toEqual([["events Аня 15:00"], true]);
  await act.setEvent(task(), false);
  expect(task()).toEqual({ ...was, event: undefined });
  expect(on("2026-12-16")).toEqual(["timed Аня 15:00"]);
});
it("без дня или ждавшее отметки встаёт на сегодня", async () => {
  for (const [rule, late] of [[{ type: "once", backlog: true }, false], [{ type: "once", date: "2026-12-14", week: true }, false], [{ type: "once", date: "2026-12-10", allDay: true, carry: true }, true]] as [Rule, boolean][]) {
    await put(A, rule, { event: undefined });
    await act.setEvent(task(), true, late);
    expect(on("2026-12-14")).toEqual(["events Аня"]);
  }
});
it("другое устройство отправило событие в «Потом» — это снова дело, и оно не потерялось", async () => {
  await put(A, { type: "once", backlog: true });
  expect(days.isEvent(task())).toBe(false);
  await put(A, { type: "once", date: "2026-12-14", week: true });
  expect(on("2026-12-14")).toEqual(["week Аня"]);
});
it("напоминает: со временем — в своё время и один раз, без времени — в утреннем сообщении", async () => {
  await put(A, { type: "once", date: "2026-12-15", allDay: true });
  expect(ring("2026-12-15", 9)).toEqual(["Аня | Сегодня"]);
  await put(B, { type: "once", date: "2026-12-15", allDay: true }, { event: undefined });
  expect(ring("2026-12-15", 9)).toEqual(["Сегодня 1 событие и 1 дело | Аня, Дело"]);
  await put(B, { type: "once", date: "2026-12-15", allDay: true });
  expect(ring("2026-12-15", 9)).toEqual(["Сегодня 2 события | Аня, Дело"]);
  await put(A, { type: "once", date: "2026-12-16", times: ["15:00"] }, { nag: true });
  expect(ring("2026-12-16", 15)).toEqual(["Аня | В 15:00"]);
  const t = sch.localToUtc(sch.parseDate("2026-12-16")!, 900, act.TZ);
  expect(wake.wakeTimes(plan(), t - 1)).toEqual([t]);
  // Отложили, пока это было делом
  await store.write([[store.newId(), { k: "snooze", task: A, slot: "1", until: t + 60_000 }]]);
  expect(wake.wakeTimes(plan(), t)).toEqual([]);
});
it("не шаг к цели, а в открытой копии — своим списком и без настроек дела", async () => {
  await store.write([[G, { k: "goal", title: "Бег", year: 2026, created: 1 }]]);
  await put(A, { type: "once", date: "2026-12-14", allDay: true, carry: true }, { goal: G, est: 30, nag: true });
  const s = store.getSnapshot();
  expect(goals.progress(G, s.tasks, s.marks, act.nowParts().day, act.TZ).next).toEqual([]);
  const seen = (await store.makeBackup()).replace(/<script[\s\S]*<\/script>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  expect(seen).toMatch(/События Аня 14 декабря 2026, в течение дня (?!·)/);
  expect(seen.match(/Аня/g)).toHaveLength(1);
});
it("повторяющееся видно и до того, как его записали; дело — нет", async () => {
  const created = Date.now();
  const rules: [Rule, string[], string][] = [
    [{ type: "yearly", date: "2027-12-13", allDay: true }, ["2026-12-13", "2025-12-13", "2027-12-13"], "2026-12-12"],
    [{ type: "yearly", date: "2028-02-29", allDay: true }, ["2024-02-29", "2026-02-28"], "2024-02-28"],
    [{ type: "monthly", days: [13], allDay: true }, ["2026-12-13", "2026-11-13"], "2026-12-12"],
    [{ type: "weekly", days: [7], allDay: true }, ["2026-12-13", "2026-12-06"], "2026-12-12"],
    [{ type: "daily", every: 3, start: "2026-12-14", allDay: true }, ["2026-12-11", "2026-12-08", "2026-12-17"], "2026-12-12"],
    [{ type: "daily", every: 1, times: ["09:00"] }, ["2026-12-13"], "bad"],
  ];
  for (const [rule, yes, no] of rules) {
    await put(A, rule, { created });
    for (const d of yes) expect([rule, d, on(d).length]).toEqual([rule, d, 1]);
    if (no !== "bad") expect([rule, on(no)]).toEqual([rule, []]);
    await put(A, rule, { created, event: undefined });
    expect(on("2026-12-13")).toEqual([]);
  }
});
it("«с 1 марта» остаётся началом; удалённое в прошлом не возвращается; о прошедшем не напоминает", async () => {
  const created = Date.now();
  await put(A, { type: "weekly", days: [1], start: "2027-03-01", allDay: true }, { created });
  expect([on("2026-12-07"), on("2027-03-01").length]).toEqual([[], 1]);
  await put(A, { type: "weekly", days: [1], allDay: true }, { created });
  await act.removeOne({ task: task(), slot: "2026-12-07" });
  await act.removeNext({ task: task(), slot: "2026-12-14" });
  expect([on("2026-11-30").length, on("2026-12-07"), on("2026-12-14"), on("2026-12-21")]).toEqual([1, [], [], []]);
  await put(B, { type: "daily", every: 1, times: ["08:00", "20:00"] }, { created });
  const now = act.nowParts().day;
  expect(wake.due(plan(), sch.localToUtc(now - 1, 600, act.TZ), sch.localToUtc(now, 20 * 60, act.TZ)).map((a) => `${a.title} | ${a.body}`)).toEqual(["Дело | В 20:00"]);
});
