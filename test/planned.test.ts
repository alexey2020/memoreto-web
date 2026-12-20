import { expect, it } from "vitest";
import { monthOf } from "../src/Calendar";
import { ONCE, planned } from "../src/core/day";
import { fmtDay, localToUtc, parseDate, type Rule } from "../src/core/schedule";
import type { Task, WithId } from "../src/core/types";

const TZ = "Europe/Luxembourg";
const d = (s: string) => parseDate(s)!;
const today = d("2026-12-14");
const task = (title: string, rule: Rule): WithId<Task> => ({ id: title, k: "task", title, rule, est: null, created: localToUtc(d("2026-12-01"), 0, TZ) });
const show = (tasks: WithId<Task>[], to = "2026-12-31") => planned(tasks, new Map(), today, d(to), today, TZ).map((x) => `${fmtDay(x.day).slice(5)}: ${x.lines.map((l) => l.line.task.title + (l.more ? ` +${l.more}` : "")).join(", ")}`);

it("обзор: по дням, без пустых дней, ежедневных дел и дел без даты", () => {
  expect(show([
    task("врач", { type: "once", date: "2026-12-17", times: ["18:30"] }),
    task("аренда", { type: "monthly", days: [17], allDay: true, carry: true }),
    task("зарядка", { type: "daily", every: 1, allDay: true }),
    task("вода", { type: "weekly", days: [1, 2, 3, 4, 5, 6, 7], allDay: true }),
    task("неделя", { type: "once", date: "2026-12-14", week: true }),
    task("потом", { type: "once", backlog: true }),
    task("таблетки", { type: "weekly", days: [7], times: ["09:00", "14:00", "21:00"] }),
    task("долг", { type: "once", date: "2026-12-10", allDay: true, carry: true }),
    task("прошло", { type: "once", date: "2026-12-10", allDay: true }),
  ])).toEqual(["12-14: долг", "12-17: врач, аренда", "12-20: таблетки +2", "12-27: таблетки +2"]);
});
it("отмеченное в обзор не попадает", () => {
  const t = task("a", { type: "once", date: "2026-12-17", allDay: true });
  const marks = new Map([["a", new Map([[ONCE, { id: "m", k: "mark" as const, task: "a", slot: ONCE, at: localToUtc(today, 60, TZ) }]])]]);
  expect(show([t])).toEqual(["12-17: a"]);
  expect(planned([t], marks, today, d("2026-12-31"), today, TZ)).toEqual([]);
});
it("месяцы листаются через границу года", () => {
  expect([0, 1, -12].map((n) => fmtDay(monthOf(today, n)))).toEqual(["2026-12-01", "2027-01-01", "2025-12-01"]);
});
