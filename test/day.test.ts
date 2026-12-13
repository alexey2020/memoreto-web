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
