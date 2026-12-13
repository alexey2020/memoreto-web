import { describe, expect, it } from "vitest";
import { buildDay, isOpen, ONCE, type Marks } from "../src/core/day";
import { localToUtc, parseDate, type Rule } from "../src/core/schedule";
import type { Task, WithId } from "../src/core/types";

const TZ = "Europe/Luxembourg";
const d = (s: string) => parseDate(s)!;
const today = d("2026-12-12"); // суббота
const task = (title: string, rule: Rule, created = "2026-12-01"): WithId<Task> => ({ id: title, k: "task", title, rule, est: null, created: localToUtc(d(created), 600, TZ) });
const mark = (t: string, slot: string, day: string): Marks => new Map([[t, new Map([[slot, { id: "m", k: "mark" as const, task: t, slot, at: localToUtc(d(day), 720, TZ) }]])]]);
const none: Marks = new Map();
const names = (t: WithId<Task>, marks: Marks, day: string) => {
  const v = buildDay([t], marks, d(day), today, TZ);
  return Object.entries(v).flatMap(([k, ls]) => ls.map((l: { since?: number }) => k + (l.since !== undefined ? "!" : "")));
};

describe("список дня", () => {
  it("разовое дело — в своём дне, отмеченное — в «Готово»", () => {
    const t = task("a", { type: "once", date: "2026-12-12", times: ["09:00"] });
    expect(names(t, none, "2026-12-12")).toEqual(["timed"]);
    expect(names(t, none, "2026-12-13")).toEqual([]);
    expect(names(t, mark("a", ONCE, "2026-12-12"), "2026-12-12")).toEqual(["done"]);
  });
  it("«до отметки» живёт только на сегодня, а после отметки — в дне отметки", () => {
    const t = task("a", { type: "once", date: "2026-12-10", allDay: true, carry: true });
    expect(names(t, none, "2026-12-10")).toEqual([]);
    expect(names(t, none, "2026-12-12")).toEqual(["allDay!"]);
    expect(names(t, none, "2026-12-13")).toEqual([]);
    const m = mark("a", ONCE, "2026-12-11");
    expect(names(t, m, "2026-12-11")).toEqual(["done"]);
    expect(names(t, m, "2026-12-12")).toEqual([]);
  });
  it("дело на неделю переезжает, пока не отмечено", () => {
    const t = task("a", { type: "once", date: "2026-11-30", week: true });
    expect(names(t, none, "2026-12-12")).toEqual(["week!"]);
    expect(names(t, none, "2026-12-01")).toEqual([]);
    expect(names(t, mark("a", ONCE, "2026-12-11"), "2026-12-11")).toEqual(["done"]);
    expect(names(t, mark("a", ONCE, "2026-12-11"), "2026-12-12")).toEqual([]);
  });
  it("бэклога в списке дня нет, отмеченный уходит из бэклога", () => {
    const t = task("a", { type: "once", backlog: true });
    expect(names(t, none, "2026-12-12")).toEqual([]);
    expect(isOpen(t, none)).toBe(true);
    expect(isOpen(t, mark("a", ONCE, "2026-12-12"))).toBe(false);
  });
  it("повторяющееся: каждая отметка — для своего времени; до создания дела его нет", () => {
    const t = task("a", { type: "daily", every: 1, times: ["09:00", "21:00"] });
    const m = mark("a", "2026-12-12 09:00", "2026-12-12");
    expect(names(t, m, "2026-12-12")).toEqual(["timed", "done"]);
    expect(names(t, m, "2026-12-13")).toEqual(["timed", "timed"]);
    expect(names(t, none, "2026-11-30")).toEqual([]);
  });
  it("повторяющееся «до отметки»: последнее неотмеченное ждёт сегодня один раз", () => {
    const t = task("a", { type: "weekly", days: [2, 4], allDay: true, carry: true });
    expect(names(t, none, "2026-12-12")).toEqual(["allDay!"]);
    expect(names(t, none, "2026-12-10")).toEqual([]);
    const m = mark("a", "2026-12-10", "2026-12-12");
    expect(names(t, m, "2026-12-12")).toEqual(["done"]);
    expect(names(t, m, "2026-12-10")).toEqual([]);
  });
});

it("в день добавления нет времени, которое уже прошло", () => {
  const TZ = "Europe/Luxembourg";
  const day = parseDate("2026-12-14")!;
  const created = Date.parse("2026-12-14T11:00:00Z"); // 12:00 на часах
  const task = (rule: object) => ({ id: "n", k: "task" as const, title: "Зарядка", est: null, created, rule: { type: "daily" as const, every: 1, ...rule } });
  const slots = (rule: object, on: number, today = on, marks: Marks = new Map()) => {
    const v = buildDay([task(rule)], marks, on, today, TZ);
    return [...v.allDay, ...v.timed, ...v.done].map((l) => l.slot);
  };
  expect(slots({ times: ["08:00"] }, day)).toEqual([]);
  expect(slots({ times: ["08:00"] }, day + 1)).toEqual(["2026-12-15 08:00"]);
  expect(slots({ times: ["08:00", "20:00"] }, day)).toEqual(["2026-12-14 20:00"]);
  expect(slots({ allDay: true }, day)).toEqual(["2026-12-14"]);
  // Отмеченное остаётся
  expect(slots({ times: ["08:00"] }, day, day, new Map([["n", new Map([["2026-12-14 08:00", { id: "m", k: "mark", task: "n", slot: "2026-12-14 08:00", at: created }]])]]))).toEqual(["2026-12-14 08:00"]);
  // «До отметки» не ждёт со времени, которого не было
  expect(slots({ type: "weekly", every: undefined, days: [1], times: ["08:00"], carry: true }, day + 1)).toEqual([]);
  expect(slots({ type: "weekly", every: undefined, days: [1], times: ["20:00"], carry: true }, day + 1)).toEqual(["2026-12-14 20:00"]);
});
