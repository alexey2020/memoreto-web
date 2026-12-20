import { describe, expect, it } from "vitest";
import { buildDay } from "../src/core/day";
import { distinct } from "../src/core/order";
import { fmtDay, localToUtc, parseDate, type Rule } from "../src/core/schedule";
import type { Mark, Task, WithId } from "../src/core/types";
import { due } from "../src/core/wake";

const TZ = "Europe/Luxembourg";
const d = (s: string) => parseDate(s)!;
const rent: Rule = { type: "monthly", days: [25], allDay: true, carry: true };
const task = (rule: Rule, more: Partial<Task> = {}): WithId<Task> => ({ id: "a", k: "task", title: "Аренда", rule, est: null, created: localToUtc(d("2026-12-01"), 600, TZ), ...more });
/** [срабатывание, когда отметили] */
const marks = (...list: [string, string][]) => new Map([["a", new Map(list.map(([slot, day], i): [string, WithId<Mark>] => [slot, { id: `m${i}`, k: "mark", task: "a", slot, at: localToUtc(d(day), 720, TZ) }]))]]);
const open = (t: WithId<Task>, day: string, m = marks()) => {
  const v = buildDay([t], m, d(day), d(day), TZ);
  return [...v.allDay, ...v.timed].map((l) => l.slot + (l.since !== undefined ? ` ждёт с ${fmtDay(l.since)}` : ""));
};

describe("ежемесячное «до отметки»", () => {
  it("каждый неотмеченный месяц ждёт отдельной строкой", () => {
    expect(open(task(rent), "2026-12-24")).toEqual([]);
    expect(open(task(rent), "2026-12-27")).toEqual(["2026-12-25 ждёт с 2026-12-25"]);
    expect(open(task(rent), "2027-01-25")).toEqual(["2026-12-25 ждёт с 2026-12-25", "2027-01-25"]);
    expect(open(task(rent), "2027-02-03")).toEqual(["2026-12-25 ждёт с 2026-12-25", "2027-01-25 ждёт с 2027-01-25"]);
  });
  it("отметка закрывает только свой месяц и видна в дне, когда её поставили", () => {
    const m = marks(["2027-01-25", "2027-01-26"]);
    expect(open(task(rent), "2027-01-26", m)).toEqual(["2026-12-25 ждёт с 2026-12-25"]);
    expect(buildDay([task(rent)], m, d("2027-01-26"), d("2027-01-26"), TZ).done.map((l) => l.slot)).toEqual(["2027-01-25"]);
    expect(open(task(rent), "2027-02-03", marks(["2026-12-25", "2027-02-01"], ["2027-01-25", "2027-01-26"]))).toEqual([]);
  });
  it("сменили число или время — отмеченные месяцы не возвращаются", () => {
    const m = marks(["2026-12-25", "2026-12-25"], ["2027-01-25", "2027-01-25"]);
    expect(open(task({ ...rent, days: [28] }), "2027-01-30", m)).toEqual([]);
    expect(open(task({ type: "monthly", days: [25], times: ["10:00"], carry: true }), "2027-01-30", m)).toEqual([]);
    expect(open(task({ ...rent, days: [1] }), "2027-02-03", m)).toEqual(["2027-02-01 ждёт с 2027-02-01"]);
  });
  it("«до отметки» включили позже — давние месяцы не считаются", () => {
    expect(open(task(rent, { since: d("2027-02-20") }), "2027-03-27")).toEqual(["2027-02-25 ждёт с 2027-02-25", "2027-03-25 ждёт с 2027-03-25"]);
  });
  it("два числа в месяце: отмеченное одно не закрывает другое", () => {
    expect(open(task({ ...rent, days: [10, 25] }), "2026-12-27", marks(["2026-12-25", "2026-12-25"]))).toEqual(["2026-12-10 ждёт с 2026-12-10"]);
  });
  it("со временем: сегодняшнее — в своё время, прошлое — вверху", () => {
    expect(open(task({ type: "monthly", days: [25], times: ["10:00"], carry: true }), "2027-01-25")).toEqual(["2026-12-25 10:00 ждёт с 2026-12-25", "2027-01-25 10:00"]);
  });
  it("еженедельное и обычное ежемесячное не накапливаются", () => {
    expect(open(task({ type: "weekly", days: [1], allDay: true, carry: true }), "2026-12-30")).toEqual(["2026-12-28 ждёт с 2026-12-28"]);
    expect(open(task({ type: "monthly", days: [25], allDay: true }), "2027-01-27")).toEqual([]);
  });
  it("утреннее уведомление напоминает о каждом месяце", () => {
    const at = localToUtc(d("2027-01-25"), 540, TZ);
    const [a] = due({ tasks: [task(rent)], marks: marks(), snoozes: new Map(), tz: TZ, morning: 540 }, at - 60_000, at);
    expect(a.body).toBe("Аренда, Аренда");
  });
});

it("перетаскивание считает дело из нескольких строк одним", () => {
  const rows = ["a", "a", "b", "c"].map((id) => ({ id }));
  const at = (id: string, to: number) => { const [list, n] = distinct(rows, id, to); return [list.map((x) => x.id).join(""), n]; };
  expect(at("c", 0)).toEqual(["abc", 0]);
  expect(at("c", 2)).toEqual(["abc", 1]);
  expect(at("b", 0)).toEqual(["abc", 0]);
  expect(at("a", 3)).toEqual(["abc", 2]);
  expect(at("a", 1)).toEqual(["abc", 0]);
  expect(at("new", 4)).toEqual(["abc", 3]);
});
