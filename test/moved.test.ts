/** Просроченный раз повторяющегося дела перенесли на сегодня или завтра; сняли «до отметки» у просроченного */
import { describe, expect, it } from "vitest";
import { buildDay, nextLine } from "../src/core/day";
import { fmtDay, localToUtc, parseDate, type Rule } from "../src/core/schedule";
import type { Mark, Task, WithId } from "../src/core/types";
import { progress } from "../src/core/goals";
import { due } from "../src/core/wake";

const TZ = "Europe/Luxembourg";
const d = (s: string) => parseDate(s)!;
const task = (rule: Rule, more: Partial<Task> = {}): WithId<Task> => ({ id: "a", k: "task", title: "Полить цветы", rule, est: null, created: localToUtc(d("2026-12-01"), 600, TZ), ...more });
const marks = (...list: [string, string][]) => new Map([["a", new Map(list.map(([slot, day], i): [string, WithId<Mark>] => [slot, { id: `m${i}`, k: "mark", task: "a", slot, at: localToUtc(d(day), 720, TZ) }]))]]);
/** Что видно в день day, если сегодня today */
const open = (t: WithId<Task>, day: string, today = day, m = marks()) => {
  const v = buildDay([t], m, d(day), d(today), TZ);
  return [...v.allDay, ...v.timed].map((l) => l.slot + (l.since !== undefined ? ` ждёт с ${fmtDay(l.since)}` : ""));
};
const weekly: Rule = { type: "weekly", days: [1], allDay: true, carry: true };
const rent: Rule = { type: "monthly", days: [10], allDay: true, carry: true };

describe("перенос одного раза", () => {
  it("на завтра: сегодня его нет, завтра он ждёт и дальше каждый день", () => {
    // Понедельник 14-го не отмечен; сегодня 16-е
    expect(open(task(weekly), "2026-12-16")).toEqual(["2026-12-14 ждёт с 2026-12-14"]);
    const t = task(weekly, { moved: { "2026-12-14": "2026-12-17" } });
    expect(open(t, "2026-12-16")).toEqual([]);
    expect(open(t, "2026-12-17", "2026-12-16")).toEqual(["2026-12-14 ждёт с 2026-12-14"]);
    expect(open(t, "2026-12-17")).toEqual(["2026-12-14 ждёт с 2026-12-14"]);
    expect(open(t, "2026-12-18")).toEqual(["2026-12-14 ждёт с 2026-12-14"]);
  });
  it("следующие разы идут по расписанию", () => {
    const t = task(weekly, { moved: { "2026-12-14": "2026-12-22" } });
    expect(open(t, "2026-12-21")).toEqual(["2026-12-21"]);
    expect(open(t, "2026-12-22")).toEqual(["2026-12-14 ждёт с 2026-12-14", "2026-12-21 ждёт с 2026-12-21"]);
  });
  it("отмеченный перенесённый раз виден в «Готово» в день отметки", () => {
    const t = task(weekly, { moved: { "2026-12-14": "2026-12-17" } });
    const m = marks(["2026-12-14", "2026-12-17"]);
    expect(open(t, "2026-12-17", "2026-12-17", m)).toEqual([]);
    expect(buildDay([t], m, d("2026-12-17"), d("2026-12-17"), TZ).done.map((l) => l.slot)).toEqual(["2026-12-14"]);
  });
  it("ежемесячное: перенесли один месяц, другой ждёт как раньше", () => {
    const t = task(rent, { moved: { "2026-12-10": "2027-01-21" } });
    expect(open(task(rent), "2027-01-20")).toEqual(["2026-12-10 ждёт с 2026-12-10", "2027-01-10 ждёт с 2027-01-10"]);
    expect(open(t, "2027-01-20")).toEqual(["2027-01-10 ждёт с 2027-01-10"]);
    expect(open(t, "2027-01-21")).toEqual(["2026-12-10 ждёт с 2026-12-10", "2027-01-10 ждёт с 2027-01-10"]);
  });
  it("без «до отметки» перенесённый раз стоит только в свой день", () => {
    const t = task({ ...weekly, carry: undefined }, { moved: { "2026-12-14": "2026-12-16" } });
    expect(open(t, "2026-12-16")).toEqual(["2026-12-14 ждёт с 2026-12-14"]);
    expect(open(t, "2026-12-17")).toEqual([]);
  });
  it("сегодняшний раз на завтра: время то же, потом ждёт без времени", () => {
    const t = task({ type: "monthly", days: [25], times: ["10:00"], carry: true }, { goal: "g", moved: { "2026-12-25 10:00": "2026-12-26" } });
    const at = (day: string, today = day) => {
      const v = buildDay([t], marks(), d(day), d(today), TZ);
      return { timed: v.timed.map((l) => [l.slot, l.min]), allDay: v.allDay.map((l) => [l.slot, l.min]) };
    };
    expect(at("2026-12-25")).toEqual({ timed: [], allDay: [] });
    expect(at("2026-12-26", "2026-12-25")).toEqual({ timed: [["2026-12-25 10:00", 600]], allDay: [] });
    expect(at("2026-12-26")).toEqual({ timed: [["2026-12-25 10:00", 600]], allDay: [] });
    expect(at("2026-12-27")).toEqual({ timed: [], allDay: [["2026-12-25 10:00", null]] });
    expect(at("2027-01-25").timed).toEqual([["2027-01-25 10:00", 600]]);
    // Напоминание — завтра в 10:00
    const now = localToUtc(d("2026-12-26"), 600, TZ);
    expect(due({ tasks: [t], marks: marks(), snoozes: new Map(), tz: TZ, morning: 540 }, now - 60_000, now).map((a) => a.at)).toEqual([now]);
    // У цели и у карточки ближайший раз — перенесённый
    expect(nextLine(t, marks(), d("2026-12-25"), 540)).toMatchObject({ slot: "2026-12-25 10:00", min: 600 });
    expect(progress("g", [t], marks(), d("2026-12-25"), TZ).next).toMatchObject([{ day: d("2026-12-26"), line: { slot: "2026-12-25 10:00" } }]);
  });
  it("напоминание о перенесённом на завтра приходит завтра, а не сегодня", () => {
    const t = task({ ...weekly, carry: true }, { moved: { "2026-12-14": "2026-12-17" } });
    const at = (day: string) => {
      const now = localToUtc(d(day), 540, TZ);
      return due({ tasks: [t], marks: marks(), snoozes: new Map(), tz: TZ, morning: 540 }, now - 60_000, now).length;
    };
    expect(at("2026-12-16")).toBe(0);
    expect(at("2026-12-17")).toBeGreaterThan(0);
  });
});
