/** Удаление повторяющегося дела: один раз, этот и следующие, все */
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import type { Rule } from "../src/core/schedule";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "localhost" });
vi.stubGlobal("BroadcastChannel", undefined);

let store: typeof import("../src/core/store");
let act: typeof import("../src/core/actions");
let days: typeof import("../src/core/day");
let sch: typeof import("../src/core/schedule");
let wake: typeof import("../src/core/wake");
const A = "a".repeat(32);
const now = Date.parse("2026-12-14T11:00Z"); // понедельник

beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.resetModules();
  [store, act, days, sch, wake] = [await import("../src/core/store"), await import("../src/core/actions"), await import("../src/core/day"), await import("../src/core/schedule"), await import("../src/core/wake")];
  await store.start();
});
const create = (rule: Rule, created = "2026-11-01T06:00Z", marks: string[] = []) => store.write([
  [A, { k: "task", title: "Полить цветы", rule, est: null, created: Date.parse(created) }],
  ...marks.map((slot): [string, import("../src/core/types").Data] => [store.newId(), { k: "mark", task: A, slot, at: Date.parse(`${slot.slice(0, 10)}T12:00Z`) }]),
]);
const task = () => store.getSnapshot().tasks[0];
/** Что видно в этот день: срабатывания, у сделанных — ✓ */
const on = (day: string) => {
  const s = store.getSnapshot();
  const v = days.buildDay(s.tasks, s.marks, sch.parseDate(day)!, act.nowParts().day, act.TZ);
  return [...v.allDay, ...v.timed, ...v.done].map((l) => l.slot + (l.done ? " ✓" : ""));
};
const weekly: Rule = { type: "weekly", days: [1], allDay: true };
const twice: Rule = { type: "daily", every: 1, times: ["09:00", "21:00"] };

it("только эту: остальные дни на месте", async () => {
  await create(weekly, undefined, ["2026-12-07"]);
  await act.removeOne({ task: task(), slot: "2026-12-14" });
  expect([on("2026-12-07"), on("2026-12-14"), on("2026-12-21")]).toEqual([["2026-12-07 ✓"], [], ["2026-12-21"]]);
  expect(days.nextLine(task(), store.getSnapshot().marks, act.nowParts().day, 0).slot).toBe("2026-12-21");
});

it("уже сделанную тоже можно удалить", async () => {
  await create(weekly, undefined, ["2026-12-14"]);
  await act.removeOne({ task: task(), slot: "2026-12-14" });
  expect(on("2026-12-14")).toEqual([]);
});

it("несколько раз в день: удаляется один; напоминания и отложенное о нём не приходят", async () => {
  await create(twice);
  await act.snooze({ task: task(), slot: "2026-12-14 21:00" }, 15);
  await act.removeOne({ task: task(), slot: "2026-12-14 21:00" });
  expect([on("2026-12-14"), on("2026-12-15")]).toEqual([["2026-12-14 09:00"], ["2026-12-15 09:00", "2026-12-15 21:00"]]);
  const s = store.getSnapshot();
  const [first] = wake.wakeTimes({ tasks: s.tasks, marks: s.marks, snoozes: s.snoozes, tz: act.TZ, morning: 540 }, now);
  expect(sch.localDay(first, act.TZ)).toBe(act.nowParts().day + 1);
});

it("эту и все будущие: прошлое и раннее время этого дня остаются", async () => {
  await create(twice, undefined, ["2026-12-13 09:00"]);
  await act.removeNext({ task: task(), slot: "2026-12-14 21:00" });
  expect([on("2026-12-13"), on("2026-12-14"), on("2026-12-15"), on("2027-03-01")]).toEqual([["2026-12-13 21:00", "2026-12-13 09:00 ✓"], ["2026-12-14 09:00"], [], []]);
});

it("перенос до отметки: удалённый раз не возвращает в список прошлый", async () => {
  await create({ ...weekly, carry: true, days: [5] });
  expect(on("2026-12-14")).toEqual(["2026-12-11"]);
  await act.removeNext({ task: task(), slot: "2026-12-11" });
  expect([on("2026-12-14"), on("2026-12-18")]).toEqual([[], []]);
});

it("ежемесячное до отметки: остальные неоплаченные ждут", async () => {
  await create({ type: "monthly", days: [5], allDay: true, carry: true }, "2026-10-01T06:00Z");
  await act.removeOne({ task: task(), slot: "2026-11-05" });
  expect(on("2026-12-14")).toEqual(["2026-10-05", "2026-12-05"]);
  await act.removeNext({ task: task(), slot: "2026-12-05" });
  expect([on("2026-12-14"), on("2027-01-05")]).toEqual([["2026-10-05"], []]);
});

it("эту и все будущие с самого первого раза — дела не остаётся; все — тоже", async () => {
  await create(weekly, "2026-12-14T06:00Z");
  await act.removeNext({ task: task(), slot: "2026-12-14" });
  expect(task()).toBeUndefined();
  await create(twice, "2026-12-14T11:00Z");
  await act.removeNext({ task: task(), slot: "2026-12-14 21:00" });
  expect(task()).toBeUndefined();
  await create(weekly, undefined, ["2026-12-07"]);
  await act.removeTask(task());
  expect([task(), on("2026-12-07")]).toEqual([undefined, []]);
});
